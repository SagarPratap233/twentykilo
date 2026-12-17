import { FunctionsHttpError } from '@supabase/supabase-js'
import { supabase } from './supabase'

export type AiAction = 'meal_text' | 'meal_image' | 'meal_label' | 'meal_match' | 'import_mapping' | 'import_extract'

// A failure the screen can explain; `code` decides whether to offer the manual path (always) or a retry
export class AiError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

// Calls the ai-parse Edge Function. Never throws a raw HTTP error: always an AiError with a plain message.
export async function callAi<T>(action: AiAction, payload: unknown): Promise<{ data: T; remaining: number }> {
  const { data, error } = await supabase.functions.invoke('ai-parse', { body: { action, payload } })
  if (error) {
    if (error instanceof FunctionsHttpError) {
      const body = (await (error.context as Response).json().catch(() => null)) as { error?: { code?: string; message?: string } } | null
      throw new AiError(body?.error?.code ?? 'TK_AI_ERROR', body?.error?.message ?? 'AI reading is unavailable right now. You can enter it by hand.')
    }
    // Couldn't reach the function at all: really offline, or the function isn't deployed / is down
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new AiError('TK_AI_OFFLINE', "You're offline, so AI reading isn't available. You can enter it by hand.")
    }
    throw new AiError('TK_AI_UNAVAILABLE', "AI reading isn't available right now. You can enter it by hand.")
  }
  return data as { data: T; remaining: number }
}

export type QuotaRow = { action: string; period: 'day' | 'week' | 'month'; max_calls: number; remaining: number }

export async function loadAiQuota(): Promise<QuotaRow[]> {
  const { data, error } = await supabase.rpc('ai_quota_status')
  if (error) throw error
  return (data ?? []) as QuotaRow[]
}
