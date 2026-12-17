// Tests for the ai-parse Edge Function's pure parts (no network, no Deno)
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { HAIKU, HANDLERS, runValidated, SONNET } from '../../supabase/functions/ai-parse/handlers.ts'
import { ImportMapping, MealItems, MealTextPayload } from '../../supabase/functions/ai-parse/schemas.ts'

const FN = join(process.cwd(), 'supabase', 'functions', 'ai-parse')
const goodMeal = { items: [{ name: 'roti', quantity: 2, unit: 'roti', preparation: null, confidence: 0.9, estimate: { grams: 80, kcal: 240, protein_g: 7, carbs_g: 40, fat_g: 6 } }] }
const attempt = (parsed: unknown) => async () => ({ parsed, inputTokens: 100, outputTokens: 20 })

describe('ai-parse handlers', () => {
  it('every action has a prompt file, a model and a quota that exists', () => {
    const sql = readFileSync(join(process.cwd(), 'supabase', 'migrations', '0005_ai_usage.sql'), 'utf8')
    for (const [action, h] of Object.entries(HANDLERS)) {
      expect(existsSync(join(FN, 'prompts', `${h.prompt}.md`)), action).toBe(true)
      expect([HAIKU, SONNET]).toContain(h.model)
      expect(sql, `limit row for ${h.quota}`).toContain(`('${h.quota}',`)
    }
  })

  it('uses Haiku for text and Sonnet for images and PDFs', () => {
    expect(HANDLERS.meal_text?.model).toBe(HAIKU)
    expect(HANDLERS.meal_image?.model).toBe(SONNET)
    expect(HANDLERS.import_extract?.model).toBe(SONNET)
  })

  it('accepts valid output first time', async () => {
    const r = await runValidated(HANDLERS.meal_text!, attempt(goodMeal))
    expect(r).toMatchObject({ ok: true, inputTokens: 100, outputTokens: 20 })
  })

  it('retries once on invalid output, counting tokens from both tries', async () => {
    let calls = 0
    const r = await runValidated(HANDLERS.meal_text!, async () => ({ parsed: calls++ === 0 ? { items: 'nope' } : goodMeal, inputTokens: 100, outputTokens: 20 }))
    expect(r).toMatchObject({ ok: true, inputTokens: 200, outputTokens: 40 })
    expect(calls).toBe(2)
  })

  it('gives up with a typed failure after the retry', async () => {
    let calls = 0
    const r = await runValidated(HANDLERS.meal_text!, async () => { calls++; return { parsed: null, inputTokens: 10, outputTokens: 0 } })
    expect(r.ok).toBe(false)
    expect(calls).toBe(2)
  })

  it('rejects output with the right shape but impossible numbers', async () => {
    const r = await runValidated(HANDLERS.meal_text!, attempt({ items: [{ ...goodMeal.items[0], quantity: -3 }] }))
    expect(r).toMatchObject({ ok: false, reason: expect.stringMatching(/quantity/) })
  })

  it('validates requests before anything is sent', () => {
    expect(MealTextPayload.safeParse({ text: '' }).success).toBe(false)
    expect(MealTextPayload.safeParse({ text: 'x'.repeat(1001) }).success).toBe(false)
    expect(HANDLERS.meal_image!.payload.safeParse({ image: { media_type: 'image/gif', data: 'x'.repeat(200) } }).success).toBe(false)
    expect(MealItems.safeParse({ items: [{ name: 'dal' }] }).success).toBe(false)
    expect(ImportMapping.safeParse({ layout: 'whatever' }).success).toBe(false)
  })

  it('meal estimates are a separate, sanity-checked field (the database is used first)', async () => {
    expect(Object.keys(MealItems.shape.items.element.shape)).toContain('estimate')
    const impossible = { items: [{ ...goodMeal.items[0], estimate: { grams: 100, kcal: 2000, protein_g: 10, carbs_g: 10, fat_g: 10 } }] }
    expect((await runValidated(HANDLERS.meal_text!, attempt(impossible))).ok).toBe(false)
    expect(readFileSync(join(FN, 'prompts', 'meal_text.md'), 'utf8')).toMatch(/uses its food database whenever it has the food/)
  })
})
