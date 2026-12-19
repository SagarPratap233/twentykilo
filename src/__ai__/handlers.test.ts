// Tests for the ai-parse Edge Function's pure parts (no network, no Deno)
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { HANDLERS, runValidated } from '../../supabase/functions/ai-parse/handlers.ts'
import { AI_CONSENT_VERSIONS, geminiRequest, MODELS, pickProvider, readGemini } from '../../supabase/functions/ai-parse/providers.ts'
import { AI_CONSENT_VERSIONS as APP_AI_CONSENT_VERSIONS, CONSENT_VERSION } from '../domain/profile'
import { PROMPTS } from '../../supabase/functions/ai-parse/prompts.ts'
import { ImportMapping, MealItems, MealTextPayload } from '../../supabase/functions/ai-parse/schemas.ts'

const goodMeal = { items: [{ name: 'roti', quantity: 2, unit: 'roti', preparation: null, confidence: 0.9, estimate: { grams: 80, kcal: 240, protein_g: 7, carbs_g: 40, fat_g: 6 } }] }
const attempt = (parsed: unknown) => async () => ({ parsed, inputTokens: 100, outputTokens: 20 })

describe('ai-parse handlers', () => {
  it('every action has a prompt and a quota that exists', () => {
    const sql = readFileSync(join(process.cwd(), 'supabase', 'migrations', '0005_ai_usage.sql'), 'utf8')
    for (const [action, h] of Object.entries(HANDLERS)) {
      expect(PROMPTS[h.prompt]?.trim(), action).toBeTruthy()
      expect(sql, `limit row for ${h.quota}`).toContain(`('${h.quota}',`)
    }
  })

  it('uses the text model for text and the vision model for images and PDFs', () => {
    expect(HANDLERS.meal_text?.tier).toBe('text')
    expect(HANDLERS.meal_image?.tier).toBe('vision')
    expect(HANDLERS.import_extract?.tier).toBe('vision')
  })

  it('marks health data as private, so it can never go to the free service', () => {
    expect(Object.entries(HANDLERS).filter(([, h]) => h.private).map(([k]) => k)).toEqual(['bca_extract', 'weekly_summary'])
    const index = readFileSync(join(process.cwd(), 'supabase/functions/ai-parse/index.ts'), 'utf8')
    expect(index.indexOf("handler.private && provider !== 'anthropic'")).toBeGreaterThan(0)
    expect(index.indexOf("handler.private && provider !== 'anthropic'")).toBeLessThan(index.indexOf("rpc('consume_ai_quota'"))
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
    expect(PROMPTS.meal_text).toMatch(/uses its food database whenever it has the food/)
  })
})

describe('AI provider', () => {
  it('is Gemini unless Claude is explicitly enabled', () => {
    for (const off of [undefined, '', 'false', '1', 'TRUE']) expect(pickProvider(off)).toBe('gemini')
    expect(pickProvider('true')).toBe('anthropic')
  })

  it('only accepts AI consent to wording that names Google', () => {
    expect(AI_CONSENT_VERSIONS).toEqual(APP_AI_CONSENT_VERSIONS)
    expect(AI_CONSENT_VERSIONS).toContain(CONSENT_VERSION)
    expect(AI_CONSENT_VERSIONS).not.toContain('v1')
  })

  it('builds a Gemini request with the photo inline, the prompt, a schema and no storage', () => {
    const data = 'x'.repeat(200)
    const req = geminiRequest(HANDLERS.meal_image!, { image: { media_type: 'image/jpeg', data }, note: null })
    expect(req).toMatchObject({ model: MODELS.gemini.vision, store: false, system_instruction: PROMPTS.meal_image })
    expect(req.input[0]).toEqual({ type: 'image', data, mime_type: 'image/jpeg' })
    expect(req.response_format.schema).toMatchObject({ type: 'object', required: ['items'] })
  })

  it('every action has a schema without number bounds', () => {
    for (const [action, h] of Object.entries(HANDLERS)) {
      const schema = JSON.stringify(geminiRequest({ ...h, content: () => [] }, {}).response_format.schema)
      expect(schema, action).not.toMatch(/"(minimum|maximum|[$]schema)"/)
    }
  })

  it('reads the answer and counts thinking tokens', async () => {
    const response = {
      status: 'completed',
      steps: [{ type: 'thought' }, { type: 'model_output', content: [{ type: 'text', text: JSON.stringify(goodMeal) }] }],
      usage: { total_input_tokens: 100, total_output_tokens: 20, total_thought_tokens: 5 },
    }
    const r = await runValidated(HANDLERS.meal_text!, async () => readGemini(response))
    expect(r).toEqual({ ok: true, data: goodMeal, inputTokens: 100, outputTokens: 25 })
  })

  it('treats an unfinished, empty or non-JSON answer as invalid', () => {
    const steps = [{ type: 'model_output', content: [{ type: 'text', text: '{"items":[' }] }]
    expect(readGemini({ status: 'completed', steps }).parsed).toBeNull()
    expect(readGemini({ status: 'incomplete', steps: [{ type: 'model_output', content: [{ type: 'text', text: '{"items":[]}' }] }] }).parsed).toBeNull()
    expect(readGemini(null).parsed).toBeNull()
  })
})
