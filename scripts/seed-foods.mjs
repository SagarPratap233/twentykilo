#!/usr/bin/env node
// Loads a food-composition table into public.foods (shared, read-only to users).
//
//   npm run seed:foods -- --file ./data/INDB.xlsx --source INDB
//   npm run seed:foods -- --url <download link> --source INDB --dry-run
//
// The repo holds no food data: check each dataset's licence before using it. The Indian Nutrient
// Databank (INDB) builds on IFCT 2017, which is © ICMR-National Institute of Nutrition. Download the file
// yourself from the publisher and point this script at it. Re-running updates rows (matched by source + code).
//
// Needs SUPABASE_SEED_URL and SUPABASE_SECRET_KEY in .env (the secret key bypasses RLS; keep it local).
import { createClient } from '@supabase/supabase-js'
import * as XLSX from 'xlsx'
import { readFileSync } from 'node:fs'

const args = process.argv.slice(2)
const flag = (name) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : undefined
}
const dryRun = args.includes('--dry-run')
const source = flag('source') ?? 'INDB'
const file = flag('file')
const url = flag('url')

if (!file && !url) {
  console.error('Give --file <path> or --url <link> to an INDB/IFCT spreadsheet or CSV.')
  process.exit(1)
}

// Everyday names people type, added as synonyms when a food's name contains the key
const SYNONYMS = {
  chapati: ['roti', 'phulka', 'fulka'], roti: ['chapati', 'phulka'], curd: ['dahi', 'yogurt'], dahi: ['curd', 'yogurt'],
  'bengal gram': ['chana', 'chole'], 'red gram': ['toor dal', 'arhar dal'], 'green gram': ['moong dal', 'mung'],
  'black gram': ['urad dal'], 'kidney bean': ['rajma'], 'cottage cheese': ['paneer'], paneer: ['cottage cheese'],
  'lady finger': ['bhindi', 'okra'], brinjal: ['baingan', 'eggplant'], 'cauliflower': ['gobi'], potato: ['aloo'],
  spinach: ['palak'], 'pigeon pea': ['toor dal', 'arhar'], 'flattened rice': ['poha'], 'semolina': ['suji', 'rava'],
}

const read = async () => {
  const buf = file ? readFileSync(file) : Buffer.from(await (await fetch(url)).arrayBuffer())
  const book = XLSX.read(buf, { type: 'buffer' })
  const sheet = book.Sheets[book.SheetNames[0]]
  return XLSX.utils.sheet_to_json(sheet, { defval: '' })
}

// Finds a column by trying name patterns (INDB uses e.g. food_name, energy_kcal, protein_g, carb_g, fat_g, fibre_g)
const pick = (row, patterns) => {
  const key = Object.keys(row).find((k) => patterns.some((p) => p.test(k.trim())))
  return key === undefined ? undefined : row[key]
}
const num = (v) => {
  const n = Number(String(v).replace(',', '.'))
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 10) / 10 : null
}

const rows = await read()
const foods = []
let skipped = 0
for (const r of rows) {
  const name = String(pick(r, [/^food_?name$/i, /^name$/i, /^food$/i]) ?? '').trim()
  const code = String(pick(r, [/^food_?code$/i, /^code$/i, /^id$/i]) ?? '').trim() || null
  const kcal = num(pick(r, [/^energy_?kcal$/i, /^kcal$/i, /^energy \(kcal\)$/i, /^calories$/i]))
  const protein = num(pick(r, [/^protein_?g?$/i, /^protein \(g\)$/i, /^protcnt$/i]))
  const carbs = num(pick(r, [/^carb_?g$/i, /^carbohydrate_?g?$/i, /^carbs?$/i, /^choavldf$/i]))
  const fat = num(pick(r, [/^fat_?g$/i, /^fat$/i, /^total fat/i, /^fatce$/i]))
  const fibre = num(pick(r, [/^fib(re|er)_?g$/i, /^fib(re|er)$/i, /^fibtg$/i])) ?? 0
  if (!name || kcal === null || protein === null || carbs === null || fat === null || kcal > 950 || protein > 100) {
    skipped++
    continue
  }
  const lower = name.toLowerCase()
  const synonyms = [...new Set(Object.entries(SYNONYMS).filter(([k]) => lower.includes(k)).flatMap(([, v]) => v))]
  foods.push({ name: name.slice(0, 200), source, source_code: code, synonyms, kcal, protein_g: protein, carbs_g: Math.min(100, carbs), fat_g: Math.min(100, fat), fibre_g: Math.min(100, fibre) })
}

console.log(`${foods.length} foods ready from ${source}; ${skipped} rows skipped (missing or impossible values).`)
if (dryRun) {
  console.table(foods.slice(0, 10))
  process.exit(0)
}

const { SUPABASE_SEED_URL, SUPABASE_SECRET_KEY } = process.env
if (!SUPABASE_SEED_URL || !SUPABASE_SECRET_KEY) {
  console.error('Set SUPABASE_SEED_URL and SUPABASE_SECRET_KEY in .env (see .env.example).')
  process.exit(1)
}
const supabase = createClient(SUPABASE_SEED_URL, SUPABASE_SECRET_KEY, { auth: { persistSession: false } })
for (let i = 0; i < foods.length; i += 500) {
  const batch = foods.slice(i, i + 500)
  const withCode = batch.filter((f) => f.source_code)
  const withoutCode = batch.filter((f) => !f.source_code)
  if (withCode.length) {
    const { error } = await supabase.from('foods').upsert(withCode, { onConflict: 'source,source_code' })
    if (error) throw error
  }
  if (withoutCode.length) {
    const { error } = await supabase.from('foods').upsert(withoutCode, { onConflict: 'source,name' })
    if (error) throw error
  }
  console.log(`Saved ${Math.min(i + 500, foods.length)} of ${foods.length}`)
}
console.log('Done.')
