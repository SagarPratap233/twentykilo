// One entry per AI action. Later steps add an entry here and in prompts.ts; nothing else changes.
// Pure: builds message content and validates output, so it is tested from src/ without Deno.
import type { z } from 'zod'
import {
  BcaExtract, BcaPayload, WeeklyPayload, WeeklySummary, ImportExtract, ImportExtractPayload, ImportMapping, ImportMappingPayload,
  MealImagePayload, MealItems, MealLabel, MealMatch, MealMatchPayload, MealTextPayload, plausibleMeal,
} from './schemas.ts'

// Content blocks in the shape Claude's Messages API takes; providers.ts converts them for Gemini (kept structural so this file needs no SDK import)
export type Block =
  | { type: 'text'; text: string }
  | { type: 'image'; source: { type: 'base64'; media_type: 'image/jpeg' | 'image/png' | 'image/webp'; data: string } }
  | { type: 'document'; source: { type: 'base64'; media_type: 'application/pdf'; data: string } }

export type Handler = {
  quota: string // the ai_limits action this counts against
  tier: 'text' | 'vision' // which model reads it: see MODELS in providers.ts
  maxTokens: number
  prompt: string // key in prompts.ts, the system prompt
  payload: z.ZodType
  output: z.ZodType
  content: (payload: never) => Block[]
  private?: boolean // health data: never sent to the free Gemini service, whose terms allow people to read it
  check?: (output: never) => string | null // extra sanity checks; a problem triggers the one retry
}

const json = (label: string, value: unknown): Block => ({ type: 'text', text: `${label}:\n${JSON.stringify(value)}` })

export const HANDLERS: Record<string, Handler> = {
  meal_text: {
    quota: 'meal_text',
    tier: 'text',
    maxTokens: 2000,
    prompt: 'meal_text',
    payload: MealTextPayload,
    output: MealItems,
    content: (p: z.infer<typeof MealTextPayload>) => [{ type: 'text', text: `<meal>${p.text}</meal>` }],
    check: plausibleMeal as (o: never) => string | null,
  },
  meal_image: {
    quota: 'meal_image',
    tier: 'vision',
    maxTokens: 2000,
    prompt: 'meal_image',
    payload: MealImagePayload,
    output: MealItems,
    content: (p: z.infer<typeof MealImagePayload>) => [
      { type: 'image', source: { type: 'base64', media_type: p.image.media_type, data: p.image.data } },
      { type: 'text', text: p.note ? `<note>${p.note}</note>` : 'List the foods in this image.' },
    ],
    check: plausibleMeal as (o: never) => string | null,
  },
  meal_label: {
    quota: 'meal_image',
    tier: 'vision',
    maxTokens: 1000,
    prompt: 'meal_label',
    payload: MealImagePayload,
    output: MealLabel,
    content: (p: z.infer<typeof MealImagePayload>) => [
      { type: 'image', source: { type: 'base64', media_type: p.image.media_type, data: p.image.data } },
      { type: 'text', text: 'Read the nutrition label.' },
    ],
  },
  meal_match: {
    quota: 'meal_match',
    tier: 'text',
    maxTokens: 1000,
    prompt: 'meal_match',
    payload: MealMatchPayload,
    output: MealMatch,
    content: (p: z.infer<typeof MealMatchPayload>) => [json('Items with candidates', p.items)],
  },
  import_mapping: {
    quota: 'import',
    tier: 'text',
    maxTokens: 4000,
    prompt: 'import_mapping',
    payload: ImportMappingPayload,
    output: ImportMapping,
    content: (p: z.infer<typeof ImportMappingPayload>) => [
      json('Headers', p.headers),
      json('Sample rows', p.rows),
      json('Exercise names found in the file', p.exercise_names),
      json('Catalog', p.catalog),
    ],
  },
  import_extract: {
    quota: 'import',
    tier: 'vision',
    maxTokens: 16000,
    prompt: 'import_extract',
    payload: ImportExtractPayload,
    output: ImportExtract,
    content: (p: z.infer<typeof ImportExtractPayload>) => [
      ...p.files.map((f): Block =>
        f.media_type === 'application/pdf'
          ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: f.data } }
          : { type: 'image', source: { type: 'base64', media_type: f.media_type, data: f.data } },
      ),
      { type: 'text', text: 'Extract every logged set from these pages.' },
    ],
  },
  bca_extract: {
    quota: 'bca',
    tier: 'vision',
    maxTokens: 2000,
    prompt: 'bca_extract',
    private: true,
    payload: BcaPayload,
    output: BcaExtract,
    content: ({ file: f }: z.infer<typeof BcaPayload>) => [
      f.media_type === 'application/pdf'
        ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: f.data } }
        : { type: 'image', source: { type: 'base64', media_type: f.media_type, data: f.data } },
      { type: 'text', text: 'Read this body-composition report.' },
    ],
  },
  weekly_summary: {
    quota: 'weekly_summary',
    tier: 'text',
    maxTokens: 500,
    prompt: 'weekly_summary',
    private: true,
    payload: WeeklyPayload,
    output: WeeklySummary,
    content: (p: z.infer<typeof WeeklyPayload>) => [json('This week', p)],
    check: ((o: z.infer<typeof WeeklySummary>) => (o.observation.trim().length < 5 || o.observation.length > 400 ? 'observation is the wrong length' : null)) as (o: never) => string | null,
  },
}

export type Attempt = { parsed: unknown; inputTokens: number; outputTokens: number }

export type RunResult =
  | { ok: true; data: unknown; inputTokens: number; outputTokens: number }
  | { ok: false; reason: string; inputTokens: number; outputTokens: number }

// Calls the model, validates the answer, and retries once on an invalid one. Tokens from both attempts are counted.
export async function runValidated(handler: Handler, attempt: () => Promise<Attempt>): Promise<RunResult> {
  let inputTokens = 0
  let outputTokens = 0
  let reason = 'invalid output'
  for (let i = 0; i < 2; i++) {
    const a = await attempt()
    inputTokens += a.inputTokens
    outputTokens += a.outputTokens
    const result = handler.output.safeParse(a.parsed)
    if (!result.success) {
      reason = 'output did not match the schema'
      continue
    }
    const problem = handler.check?.(result.data as never) ?? null
    if (problem) {
      reason = problem
      continue
    }
    return { ok: true, data: result.data, inputTokens, outputTokens }
  }
  return { ok: false, reason, inputTokens, outputTokens }
}
