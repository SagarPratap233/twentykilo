// ai-parse: the only code that talks to an AI service (Gemini, or Claude when enabled). Every AI feature in the app calls this with { action, payload }.
// Order of checks: signed in → AI consent → valid request → quota → AI (30 s) → validated JSON → usage logged.
// Logs token counts only: never the user's text, images or files.
import Anthropic from '@anthropic-ai/sdk'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'
import { createClient } from '@supabase/supabase-js'
import { HANDLERS, runValidated, type Attempt, type Handler } from './handlers.ts'
import { PROMPTS } from './prompts.ts'
import { AI_CONSENT_VERSIONS, GEMINI_REVISION, GEMINI_URL, geminiRequest, MODELS, pickProvider, ProviderError, readGemini } from './providers.ts'
import { RequestBody } from './schemas.ts'

const TIMEOUT_MS = 30_000

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

// Errors the app shows as-is (plain English) or maps by code; nothing technical leaves this function
function reply(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
}
const fail = (status: number, code: string, message: string) => reply(status, { error: { code, message } })

// Gemini's free tier unless ANTHROPIC_ENABLED is "true". Keys are Supabase secrets; never in the app.
const provider = pickProvider(Deno.env.get('ANTHROPIC_ENABLED'))

async function askGemini(handler: Handler, payload: unknown, signal: AbortSignal): Promise<Attempt> {
  const key = Deno.env.get('GEMINI_API_KEY')
  if (!key) throw new ProviderError(401, 'GEMINI_API_KEY is not set')
  const response = await fetch(GEMINI_URL, {
    method: 'POST',
    headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json', 'Api-Revision': GEMINI_REVISION },
    body: JSON.stringify(geminiRequest(handler, payload)),
    signal,
  })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null
    throw new ProviderError(response.status, body?.error?.message ?? '')
  }
  return readGemini(await response.json())
}

let anthropic: Anthropic | undefined
async function askClaude(handler: Handler, payload: unknown, signal: AbortSignal): Promise<Attempt> {
  anthropic ??= new Anthropic({
    apiKey: Deno.env.get('ANTHROPIC_API_KEY'),
    timeout: TIMEOUT_MS,
    maxRetries: 0, // we retry once ourselves, on invalid output; the deadline below covers both tries
  })
  try {
    const response = await anthropic.messages.parse(
      {
        model: MODELS.anthropic[handler.tier],
        max_tokens: handler.maxTokens,
        system: PROMPTS[handler.prompt],
        messages: [{ role: 'user', content: handler.content(payload as never) }],
        output_config: { format: zodOutputFormat(handler.output), effort: 'low' },
      },
      { signal },
    )
    return {
      parsed: response.stop_reason === 'end_turn' ? response.parsed_output : null,
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
    }
  } catch (err) {
    if (err instanceof Anthropic.APIError && err.status) throw new ProviderError(err.status, err.message)
    throw err
  }
}

const ask = provider === 'anthropic' ? askClaude : askGemini

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return fail(405, 'method', 'Use POST.')

  // 1. Signed in: a Supabase client acting as the caller, so RLS and auth.uid() apply to everything below
  const authorization = req.headers.get('Authorization') ?? ''
  // The app sends its publishable key as `apikey`; using it means rotating keys needs no change here
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    req.headers.get('apikey') ?? Deno.env.get('SUPABASE_ANON_KEY') ?? '',
    { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } },
  )
  const { data: userData, error: userError } = await supabase.auth.getUser(authorization.replace(/^Bearer\s+/i, ''))
  if (userError || !userData.user) {
    // Why sign-in failed (e.g. "invalid JWT", "Invalid API key"): never contains the token itself
    console.error('ai-parse auth', userError?.status ?? '', userError?.message?.slice(0, 120) ?? 'no user')
    return fail(401, 'auth', 'Your session has expired. Sign out and sign back in.')
  }

  // 2. Consent (c): the latest AI decision must be a yes, to wording that names the service we send to
  const { data: consent, error: consentError } = await supabase
    .from('consents')
    .select('granted, text_version')
    .eq('kind', 'ai')
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (consentError) return fail(500, 'server', 'Something went wrong. Please try again.')
  if (consent?.granted !== true || !AI_CONSENT_VERSIONS.includes(consent.text_version)) {
    return fail(403, 'TK_AI_CONSENT', 'AI reading is off. To use it, read the updated note in Settings → Privacy and turn it on.')
  }

  // 3. A known action with a valid payload
  let body: unknown
  try {
    body = await req.json()
  } catch {
    return fail(400, 'request', 'That request could not be read.')
  }
  const parsedBody = RequestBody.safeParse(body)
  const handler = parsedBody.success ? HANDLERS[parsedBody.data.action] : undefined
  if (!parsedBody.success || !handler) return fail(400, 'request', 'Unknown AI action.')
  const payload = handler.payload.safeParse(parsedBody.data.payload)
  if (!payload.success) return fail(400, 'request', 'That file or text is not something AI reading can take.')

  // Health reports and summaries go only to Claude, under its commercial terms
  if (handler.private && provider !== 'anthropic') {
    return fail(403, 'TK_AI_PRIVATE', "Photo reading is off for health reports, to keep them private. Type the numbers in instead.")
  }

  // 4. Quota: checked and recorded in one transaction
  const { data: quota, error: quotaError } = await supabase.rpc('consume_ai_quota', { p_action: handler.quota })
  if (quotaError) {
    if (/TK_AI_LIMIT/.test(quotaError.message)) {
      return fail(429, 'TK_AI_LIMIT', "You've used your AI allowance for this for now. You can still enter it by hand.")
    }
    return fail(500, 'server', 'Something went wrong. Please try again.')
  }
  const usageId = (quota as { id: number; remaining: number }).id
  const remaining = (quota as { id: number; remaining: number }).remaining

  // 5. The AI service, with one retry on invalid output, inside one 30 s deadline
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  let result: Awaited<ReturnType<typeof runValidated>> | null = null
  let failure: { status: number; code: string; message: string } | null = null
  try {
    result = await runValidated(handler, () => ask(handler, payload.data, controller.signal))
    if (!result.ok) failure = { status: 422, code: 'TK_AI_UNREADABLE', message: "AI couldn't read that clearly. Try again or enter it by hand." }
  } catch (err) {
    failure =
      controller.signal.aborted
        ? { status: 504, code: 'TK_AI_TIMEOUT', message: 'AI reading took too long. Try again or enter it by hand.' }
        : err instanceof ProviderError && (err.status === 429 || err.status >= 500)
          ? { status: 503, code: 'TK_AI_BUSY', message: 'AI reading is busy or has reached its free limit. Try again later or enter it by hand.' }
          : { status: 502, code: 'TK_AI_ERROR', message: 'AI reading is unavailable right now. You can enter it by hand.' }
    // Status, plus the service's reason when it refused the request or key (it names the problem, not the user's content)
    console.error(
      'ai-parse', provider, handler.quota, err instanceof ProviderError ? err.status : (err as Error).name,
      err instanceof ProviderError && err.status < 500 ? err.detail.slice(0, 300) : '',
    )
  } finally {
    clearTimeout(timer)
  }

  // 6. Log tokens; a failed call gives the quota slot back (ok = false is not counted)
  await supabase.rpc('finish_ai_usage', {
    p_id: usageId,
    p_model: MODELS[provider][handler.tier],
    p_input: result?.inputTokens ?? 0,
    p_output: result?.outputTokens ?? 0,
    p_ok: result?.ok === true,
  })

  if (failure || !result?.ok) {
    const f = failure ?? { status: 422, code: 'TK_AI_UNREADABLE', message: "AI couldn't read that clearly. Enter it by hand." }
    return fail(f.status, f.code, f.message)
  }
  return reply(200, { data: result.data, remaining })
})
