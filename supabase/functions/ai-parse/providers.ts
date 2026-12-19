// Which AI service reads the request. Gemini (free tier) is the default; Claude is used only when the Supabase secret
// ANTHROPIC_ENABLED is "true". Pure: builds requests and reads answers, so it is tested from src/ without network or Deno.
import { z } from 'zod'
import type { Attempt, Block, Handler } from './handlers.ts'
import { PROMPTS } from './prompts.ts'

export type Provider = 'gemini' | 'anthropic'

// Anything but exactly "true" keeps Claude off
export const pickProvider = (anthropicEnabled: string | undefined): Provider => (anthropicEnabled === 'true' ? 'anthropic' : 'gemini')

// text: typed meals, matching, spreadsheets. vision: photos and PDFs.
export const MODELS: Record<Provider, Record<Handler['tier'], string>> = {
  gemini: { text: 'gemini-3.5-flash-lite', vision: 'gemini-helium' },
  anthropic: { text: 'claude-haiku-5-5', vision: 'claude-sonnet-5-5' },
}

// AI consents that name Google. Earlier ones (v1) named only Anthropic, so they don't cover sending anything to Gemini.
export const AI_CONSENT_VERSIONS = ['v2']

export const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions'
export const GEMINI_REVISION = '2026-05-20'

const THINKING_ROOM = 2000 // thinking tokens may count towards the output limit

function geminiPart(b: Block) {
  return b.type === 'text' ? b : { type: b.type, data: b.source.data, mime_type: b.source.media_type }
}

// The answer's shape as JSON Schema. Number bounds are dropped (they bloat Gemini's grammar); runValidated checks them with zod.
function schemaFor(output: z.ZodType): Record<string, unknown> {
  const { $schema: _, ...schema } = z.toJSONSchema(output, {
    override: ({ jsonSchema }) => {
      delete jsonSchema.minimum
      delete jsonSchema.maximum
    },
  }) as Record<string, unknown>
  return schema
}

export function geminiRequest(handler: Handler, payload: unknown) {
  return {
    model: MODELS.gemini[handler.tier],
    store: false, // don't keep the request for later retrieval
    system_instruction: PROMPTS[handler.prompt],
    input: handler.content(payload as never).map(geminiPart),
    response_format: { type: 'text', mime_type: 'application/json', schema: schemaFor(handler.output) },
    generation_config: {
      thinking_level: handler.tier === 'text' ? 'minimal' : 'low',
      max_output_tokens: handler.maxTokens + THINKING_ROOM,
    },
  }
}

type GeminiResponse = {
  status?: string
  steps?: { type?: string; content?: { type?: string; text?: string }[] }[]
  usage?: { total_input_tokens?: number; total_output_tokens?: number; total_thought_tokens?: number }
}

// Unfinished or non-JSON answers come back as parsed: null, which triggers the one retry
export function readGemini(response: unknown): Attempt {
  const r = (response ?? {}) as GeminiResponse
  let parsed: unknown = null
  if (r.status === 'completed') {
    const text = (r.steps ?? [])
      .filter((s) => s.type === 'model_output')
      .flatMap((s) => s.content ?? [])
      .map((c) => (c.type === 'text' ? (c.text ?? '') : ''))
      .join('')
    try {
      parsed = JSON.parse(text)
    } catch {
      parsed = null
    }
  }
  return {
    parsed,
    inputTokens: r.usage?.total_input_tokens ?? 0,
    outputTokens: (r.usage?.total_output_tokens ?? 0) + (r.usage?.total_thought_tokens ?? 0),
  }
}

// A refused call, from either service. `detail` is for the function's log only.
export class ProviderError extends Error {
  readonly status: number
  readonly detail: string
  constructor(status: number, detail: string) {
    super(`AI provider error ${status}`)
    this.status = status
    this.detail = detail
  }
}
