import { supabase } from './supabase'
import { lastErrorId } from '../monitoring'

export const APP_VERSION = __APP_VERSION__

// What the person typed plus where they were. Never a screenshot or any health data.
export async function sendFeedback(text: string, route: string): Promise<void> {
  const { error } = await supabase.from('feedback').insert({
    text: text.trim().slice(0, 2000), route, app_version: APP_VERSION, platform: navigator.userAgent.slice(0, 200), sentry_event_id: lastErrorId() ?? null,
  })
  if (error) throw error
}
