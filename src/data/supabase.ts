import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY


// Fail loudly at startup if config is missing, not later on the first query
if (!url || !key) {
  throw new Error('Missing VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY')
}

// The publishable key is visible to anyone using the app.
// That is safe ONLY because RLS (T4) restricts every row to its owner.
export const supabase = createClient(url, key)
