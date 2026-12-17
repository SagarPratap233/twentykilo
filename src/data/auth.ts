import { supabase } from './supabase'

// Returns true when the account still needs its email confirmed before signing in
// The invite code and date of birth go in the sign-up metadata; the database checks both (migration 0004)
export async function signUp(email: string, password: string, extra: { inviteCode: string; dateOfBirth: string }): Promise<boolean> {
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { invite_code: extra.inviteCode, date_of_birth: extra.dateOfBirth } },
  })
  if (error) throw error
  return data.session === null
}

export async function signIn(email: string, password: string): Promise<void> {
  const { error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) throw error
}

export async function signOut(): Promise<void> {
  const { error } = await supabase.auth.signOut()

  if (error) throw error
}

// Emails a reset link that opens the app in "set a new password" mode
export async function requestPasswordReset(email: string): Promise<void> {
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin })
  if (error) throw error
}

export async function updatePassword(password: string): Promise<void> {
  const { error } = await supabase.auth.updateUser({ password })
  if (error) throw error
}
