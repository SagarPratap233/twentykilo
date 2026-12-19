import { supabase } from './supabase'
import { deleteAllPhotos } from './photos'
import { OWNED_TABLES } from '../domain/ownedTables'
import { CONSENT_VERSION, latestConsents, type ConsentKind, type Consents, type Profile } from '../domain/profile'

type ProfileDb = {
  sex: Profile['sex']
  date_of_birth: string | null
  height_mm: number | null
  experience: Profile['experience']
  goal: Profile['goal']
  goal_weight_g?: number | null
  onboarded_at: string | null
}

const EMPTY_PROFILE: Profile = { sex: null, dateOfBirth: null, heightMm: null, experience: null, goal: null, goalWeightG: null, onboardedAt: null }

// True when the account limit is reached. Safe to call before signing up. (check_invite is the function's old name.)
export async function signupIsFull(): Promise<boolean> {
  const { data, error } = await supabase.rpc('check_invite', { p_code: '' })
  if (error) throw error
  return data === 'full'
}

export async function loadProfile(): Promise<Profile> {
  const { data, error } = await supabase
    .from('profiles')
    .select('*') // all columns, so a database one update behind still signs people in
    .maybeSingle()
  if (error) throw error
  const row = data as ProfileDb | null
  if (!row) return EMPTY_PROFILE
  return {
    sex: row.sex,
    dateOfBirth: row.date_of_birth,
    heightMm: row.height_mm,
    experience: row.experience,
    goal: row.goal,
    goalWeightG: row.goal_weight_g ?? null,
    onboardedAt: row.onboarded_at,
  }
}

export async function saveProfile(userId: string, p: Partial<Profile>): Promise<void> {
  const row: Record<string, unknown> = { user_id: userId, updated_at: new Date().toISOString() }
  if (p.sex !== undefined) row.sex = p.sex
  if (p.dateOfBirth !== undefined) row.date_of_birth = p.dateOfBirth
  if (p.heightMm !== undefined) row.height_mm = p.heightMm
  if (p.experience !== undefined) row.experience = p.experience
  if (p.goal !== undefined) row.goal = p.goal
  if (p.goalWeightG !== undefined) row.goal_weight_g = p.goalWeightG
  if (p.onboardedAt !== undefined) row.onboarded_at = p.onboardedAt
  const { error } = await supabase.from('profiles').upsert(row)
  if (error) throw error
}

export async function loadConsents(): Promise<Consents> {
  const { data, error } = await supabase.from('consents').select('kind, granted, text_version, created_at')
  if (error) throw error
  return latestConsents(
    ((data ?? []) as { kind: ConsentKind; granted: boolean; text_version: string; created_at: string }[]).map((r) => ({
      kind: r.kind,
      granted: r.granted,
      textVersion: r.text_version,
      createdAt: r.created_at,
    })),
  )
}

// Appends a decision; history is never edited
export async function recordConsents(decisions: Partial<Consents>): Promise<void> {
  const rows = Object.entries(decisions).map(([kind, granted]) => ({ kind, granted, text_version: CONSENT_VERSION }))
  if (rows.length === 0) return
  const { error } = await supabase.from('consents').insert(rows)
  if (error) throw error
}


// "Download my data": one JSON document with every row the user owns
export async function exportMyData(email: string): Promise<string> {
  const out: Record<string, unknown> = { exported_at: new Date().toISOString(), email }
  for (const table of OWNED_TABLES) {
    const { data, error } = await supabase.from(table).select('*')
    if (error) {
      // A table from a later migration may not exist yet on this database
      if (/does not exist|schema cache|PGRST205/i.test(error.message)) continue
      throw error
    }
    // household_measures also holds shared defaults (user_id null); only export the user's own
    out[table] = table === 'household_measures' ? (data ?? []).filter((r: { user_id?: string | null }) => r.user_id) : data
  }
  return JSON.stringify(out, null, 2)
}

// Deletes the account and, through cascades, every row that belongs to it. Then signs out locally.
export async function deleteMyAccount(userId: string): Promise<void> {
  await deleteAllPhotos(userId) // files first: once the account is gone nobody can reach them to delete them
  const { error } = await supabase.rpc('delete_my_account')
  if (error) throw error
  await supabase.auth.signOut({ scope: 'local' })
}
