// Body-composition reports: sanity checks, what the numbers mean, and which goal they point to.
// Pure code decides all of it. AI may copy numbers off a report, never judge them.
import type { Goal, Sex } from './profile'
import { parseDate, type Table } from './importMapping'
import { localDate } from './trend'

export type Segments = { armKg?: number; legKg?: number; trunkKg?: number } // lean mass; arms and legs are the left/right average

export type BodyReport = {
  date: string // YYYY-MM-DD
  device: string | null
  weightG: number | null
  smmG: number | null
  fatMassG: number | null
  bodyFatPct: number
  visceralLevel: number | null
  bmrKcal: number | null
  tbwG: number | null
  segments: Segments
  source: 'ai' | 'manual' | 'file'
}

export type ReportDraft = Omit<BodyReport, 'bodyFatPct'> & { bodyFatPct: number | null }

export const emptyReport = (date: string): ReportDraft => ({
  date, device: null, weightG: null, smmG: null, fatMassG: null, bodyFatPct: null,
  visceralLevel: null, bmrKcal: null, tbwG: null, segments: {}, source: 'manual',
})

// What human bodies measure; outside these a digit was misread. Same limits as the database, or tighter.
const RANGES: { key: keyof ReportDraft; label: string; min: number; max: number; show: (n: number) => string }[] = [
  { key: 'weightG', label: 'Weight', min: 30_000, max: 300_000, show: (n) => `${n / 1000} kg` },
  { key: 'bodyFatPct', label: 'Body fat', min: 3, max: 70, show: (n) => `${n}%` },
  { key: 'fatMassG', label: 'Fat mass', min: 1_000, max: 200_000, show: (n) => `${n / 1000} kg` },
  { key: 'smmG', label: 'Muscle mass', min: 8_000, max: 100_000, show: (n) => `${n / 1000} kg` },
  { key: 'visceralLevel', label: 'Visceral fat level', min: 1, max: 59, show: String },
  { key: 'bmrKcal', label: 'BMR', min: 700, max: 4_000, show: (n) => `${n} kcal` },
  { key: 'tbwG', label: 'Body water', min: 15_000, max: 120_000, show: (n) => `${n / 1000} kg` },
]

// Fat mass, weight and body fat % describe the same thing: any two give the third
export function completeReport(r: ReportDraft): ReportDraft {
  const out = { ...r }
  if (out.bodyFatPct === null && out.fatMassG !== null && out.weightG) out.bodyFatPct = Math.round((out.fatMassG / out.weightG) * 1000) / 10
  if (out.fatMassG === null && out.bodyFatPct !== null && out.weightG !== null) out.fatMassG = Math.round((out.weightG * out.bodyFatPct) / 100)
  return out
}

// `blocking`: can't be saved. Otherwise a warning the user can accept (machines round differently).
export type ReportProblem = { message: string; blocking: boolean }

export function reportProblems(raw: ReportDraft, today: string): ReportProblem[] {
  const r = completeReport(raw)
  const out: ReportProblem[] = []
  if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date)) out.push({ message: 'Enter the date of the report.', blocking: true })
  else if (r.date > today) out.push({ message: 'The report date is in the future.', blocking: true })
  if (r.bodyFatPct === null) out.push({ message: 'Enter body fat %, or both weight and fat mass.', blocking: true })
  for (const f of RANGES) {
    const v = r[f.key] as number | null
    if (v !== null && (v < f.min || v > f.max)) {
      out.push({ message: `${f.label} of ${f.show(v)} isn't possible. It should be ${f.show(f.min)} to ${f.show(f.max)}.`, blocking: true })
    }
  }
  if (r.weightG !== null && r.fatMassG !== null && r.bodyFatPct !== null) {
    const pct = (r.fatMassG / r.weightG) * 100
    if (Math.abs(pct - r.bodyFatPct) > 1) {
      out.push({ message: `Fat mass ÷ weight gives ${pct.toFixed(1)}% body fat, but ${r.bodyFatPct}% is entered. One of them is wrong.`, blocking: true })
    }
  }
  if (r.weightG !== null && r.smmG !== null && r.fatMassG !== null && r.smmG > r.weightG - r.fatMassG) {
    out.push({ message: 'Muscle mass is more than everything that isn’t fat. Check muscle mass, fat mass and weight.', blocking: true })
  }
  if (r.weightG !== null && r.tbwG !== null && r.tbwG > r.weightG * 0.8) {
    out.push({ message: 'Body water is more than 80% of weight. Check it.', blocking: true })
  }
  return out
}

// Fat mass + lean mass should come to the weight within 1.5 kg (only when the report prints lean mass itself)
export function leanMismatch(weightG: number, fatMassG: number, leanG: number): string | null {
  const gap = Math.abs(fatMassG + leanG - weightG)
  return gap > 1500 ? `Fat mass + lean mass is ${(gap / 1000).toFixed(1)} kg away from the weight. Check all three.` : null
}

export function leanMassG(r: Pick<BodyReport, 'weightG' | 'fatMassG' | 'bodyFatPct'>, fallbackWeightG: number | null = null): number | null {
  const w = r.weightG ?? fallbackWeightG
  if (w === null) return null
  return Math.round(w - (r.weightG !== null && r.fatMassG !== null ? r.fatMassG : (w * r.bodyFatPct) / 100))
}

// Healthy body-fat ranges by sex and age (Gallagher et al., Am J Clin Nutr 2000).
// Below `low` is under the healthy range; `high` to `veryHigh` is above it; over `veryHigh` is well above it.
type FatRange = { fromAge: number; low: number; high: number; veryHigh: number }
export const FAT_RANGES: Record<Sex, FatRange[]> = {
  male: [
    { fromAge: 0, low: 8, high: 20, veryHigh: 25 },
    { fromAge: 40, low: 11, high: 22, veryHigh: 28 },
    { fromAge: 60, low: 13, high: 25, veryHigh: 30 },
  ],
  female: [
    { fromAge: 0, low: 21, high: 33, veryHigh: 39 },
    { fromAge: 40, low: 23, high: 34, veryHigh: 40 },
    { fromAge: 60, low: 24, high: 36, veryHigh: 42 },
  ],
}

export function fatRange(sex: Sex, age: number): FatRange {
  return FAT_RANGES[sex].filter((r) => age >= r.fromAge).at(-1)!
}

export const VISCERAL_HIGH = 10 // most machines count 1–9 as normal

export type FatStatus = 'below' | 'healthy' | 'above' | 'well_above'
export type ReportStatus = { fat: FatStatus; text: string; doctor: string | null; goal: Goal; why: string }

export function reportStatus(r: Pick<BodyReport, 'bodyFatPct' | 'visceralLevel'>, sex: Sex, age: number): ReportStatus {
  const range = fatRange(sex, age)
  const bf = r.bodyFatPct
  const fat: FatStatus = bf < range.low ? 'below' : bf <= range.high ? 'healthy' : bf <= range.veryHigh ? 'above' : 'well_above'
  const span = `The healthy range for your age and sex is ${range.low}–${range.high}%.`
  const text = {
    below: `Your body fat of ${bf}% is below the healthy range. ${span}`,
    healthy: `Your body fat of ${bf}% is in the healthy range. ${span}`,
    above: `Your body fat of ${bf}% is a little above the healthy range. ${span}`,
    well_above: `Your body fat of ${bf}% is above the healthy range. ${span}`,
  }[fat]
  const flags = [
    r.visceralLevel !== null && r.visceralLevel >= VISCERAL_HIGH && `a visceral fat level of ${r.visceralLevel}`,
    fat === 'below' && 'very low body fat',
    fat === 'well_above' && 'high body fat',
  ].filter(Boolean)
  const doctor = flags.length > 0 ? `This report shows ${flags.join(' and ')}. It's worth mentioning to a doctor.` : null

  // The upper half of the healthy range leaves room to swap fat for muscle; the lower half is a good place to build from
  const middle = (range.low + range.high) / 2
  const [goal, why]: [Goal, string] =
    fat === 'above' || fat === 'well_above' ? ['cut', 'Body fat is above the healthy range, so losing fat comes first.']
      : fat === 'below' ? ['lean_bulk', 'Body fat is already low, so there is nothing to cut.']
        : bf > middle ? ['recomp', 'You are in the upper half of the healthy range: lose a little fat while building muscle.']
          : ['lean_bulk', 'You are in the lower half of the healthy range: a good place to build muscle from.']
  return { fat, text, doctor, goal, why }
}

// Latest report, if it is recent enough to calculate from
export const REPORT_MAX_AGE_DAYS = 180
export function currentReport(reports: BodyReport[], today: string): BodyReport | null {
  const last = [...reports].sort((a, b) => a.date.localeCompare(b.date)).at(-1)
  if (!last) return null
  return (Date.parse(today) - Date.parse(last.date)) / 86_400_000 <= REPORT_MAX_AGE_DAYS ? last : null
}

// ---- Exports with many readings (CSV or Excel from a smart scale) ----

const num = (cell: string | undefined): number | null => {
  const m = /-?\d+(?:[.,]\d+)?/.exec(cell ?? '')
  return m ? Number(m[0].replace(',', '.')) : null
}

const COLUMNS = {
  date: /^(date|time|measured|test date|timestamp)/i,
  bodyFatPct: /(body ?fat|\bpbf\b|percent body fat|fat).*(%|percent|rate|ratio)|^pbf$|^body ?fat$/i,
  fatMass: /(fat mass|mass of body fat|^bfm)/i,
  smm: /(skeletal muscle|^smm|^muscle mass)/i,
  visceral: /visceral/i,
  bmr: /(\bbmr\b|basal)/i,
  water: /(total body water|^tbw|body water).*(kg|lb|l\b|mass)|^tbw/i,
  weight: /^(body ?)?weight/i,
} as const

// Finds the columns by name and makes one report per date (the last reading of the day wins).
// Null when the file has no date or no body-fat column.
export function reportsFromTable(t: Table): { reports: ReportDraft[]; skipped: number } | null {
  const at = (re: RegExp, not?: RegExp) => t.headers.findIndex((h) => re.test(h.trim()) && !(not?.test(h)))
  const col = {
    date: at(COLUMNS.date), bodyFatPct: at(COLUMNS.bodyFatPct, /visceral|subcutaneous|mass/i), fatMass: at(COLUMNS.fatMass, /free|visceral/i),
    smm: at(COLUMNS.smm, /%|percent/i), visceral: at(COLUMNS.visceral, /area|cm/i), bmr: at(COLUMNS.bmr), water: at(COLUMNS.water), weight: at(COLUMNS.weight, /target|goal|control/i),
  }
  if (col.date < 0 || (col.bodyFatPct < 0 && (col.fatMass < 0 || col.weight < 0))) return null
  // 13/02 can only be day-first and 02/13 only month-first; otherwise day-first, as used in India
  const monthFirst = t.rows.some((r) => Number(/^\d{1,2}[/.-](\d{1,2})/.exec(r[col.date] ?? '')?.[1] ?? 0) > 12)
  const grams = (row: string[], c: number): number | null => {
    const v = c < 0 ? null : num(row[c])
    if (v === null || v <= 0) return null
    const lb = /lb|pound/i.test(`${t.headers[c]} ${row[c]}`)
    return Math.round(v * (lb ? 453.59237 : 1000))
  }
  // Segment columns: "Right Arm Lean Mass(kg)". Left and right are averaged.
  const lean = (part: string) => t.headers.flatMap((h, i) => (new RegExp(`${part}.*lean`, 'i').test(h) && !/fat/i.test(h) ? [i] : []))
  const [arms, legs, trunk] = [lean('(right|left) ?arm'), lean('(right|left) ?leg'), lean('trunk')]
  const segmentKg = (row: string[], cols: number[]) => {
    const found = cols.map((c) => grams(row, c)).filter((v) => v !== null)
    return found.length > 0 ? Math.round(found.reduce((a, b) => a + b, 0) / found.length / 10) / 100 : undefined
  }
  const deviceAt = at(/device|model|equipment/i)
  const inBody = t.headers.some((h) => /inbody/i.test(h))
  const device = (row: string[]) => {
    const d = deviceAt < 0 ? '' : (row[deviceAt] ?? '').replace(/^-$/, '')
    return d || inBody ? `${inBody && !/inbody/i.test(d) ? 'InBody ' : ''}${d}`.trim().slice(0, 80) : null
  }
  const positive = (row: string[], c: number) => { const v = c < 0 ? null : num(row[c]); return v !== null && v > 0 ? v : null }
  const byDate = new Map<string, { at: string; report: ReportDraft }>()
  let skipped = 0
  for (const row of t.rows) {
    const iso = parseDate(row[col.date] ?? '', monthFirst ? 'MM/DD/YYYY' : 'DD/MM/YYYY')
    const bmr = positive(row, col.bmr)
    const draft = iso === null ? null : completeReport({
      ...emptyReport(localDate(new Date(iso))), source: 'file', device: device(row),
      segments: { armKg: segmentKg(row, arms), legKg: segmentKg(row, legs), trunkKg: segmentKg(row, trunk) },
      weightG: grams(row, col.weight), fatMassG: grams(row, col.fatMass), smmG: grams(row, col.smm), tbwG: grams(row, col.water),
      bodyFatPct: positive(row, col.bodyFatPct), visceralLevel: positive(row, col.visceral), bmrKcal: bmr === null ? null : Math.round(bmr),
    })
    if (!iso || !draft || reportProblems(draft, draft.date).some((p) => p.blocking)) { skipped++; continue }
    const before = byDate.get(draft.date)
    if (!before || before.at <= iso) byDate.set(draft.date, { at: iso, report: draft })
  }
  return { reports: [...byDate.values()].map((x) => x.report).sort((a, b) => a.date.localeCompare(b.date)), skipped }
}
