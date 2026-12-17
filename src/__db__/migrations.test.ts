import { describe, expect, it } from 'vitest'
import { addUser, asUser, createDb, migrationFiles, tablesWithoutRls } from './harness'

const A = '00000000-0000-4000-8000-00000000000a'
const B = '00000000-0000-4000-8000-00000000000b'

describe('migrations', () => {
  it('all apply cleanly, in order', async () => {
    expect(migrationFiles().length).toBeGreaterThanOrEqual(2)
    await createDb()
  })

  it('every public table has row-level security on', async () => {
    const db = await createDb()
    expect(await tablesWithoutRls(db)).toEqual([])
  })

  it('anonymous users can read nothing', async () => {
    const db = await createDb()
    await expect(asUser(db, null, (q) => q.query('select * from public.workouts'))).rejects.toThrow(/permission denied/)
  })

  it("a user never sees another user's workouts", async () => {
    const db = await createDb()
    await addUser(db, A)
    await addUser(db, B)
    await asUser(db, A, (q) =>
      q.query(`select public.save_session($1::jsonb, '[]'::jsonb, '[]'::jsonb, null)`, [
        JSON.stringify({ id: '10000000-0000-4000-8000-000000000001', workout_name: 'A', notes: '', duration_s: 60 }),
      ]),
    )
    expect(await asUser(db, A, (q) => q.query('select id from public.workouts'))).toHaveLength(1)
    expect(await asUser(db, B, (q) => q.query('select id from public.workouts'))).toHaveLength(0)
  })
})

describe('0003 units', () => {
  it('defaults to kg and cm and only accepts known units', async () => {
    const db = await createDb()
    await addUser(db, A)
    await asUser(db, A, (q) => q.query(`insert into public.user_settings (next_workout_index) values (0)`))
    const [row] = await asUser(db, A, (q) => q.query<{ weight_unit: string; height_unit: string }>('select weight_unit, height_unit from public.user_settings'))
    expect(row).toEqual({ weight_unit: 'kg', height_unit: 'cm' })
    await expect(asUser(db, A, (q) => q.query(`update public.user_settings set weight_unit = 'stone'`))).rejects.toThrow(/check/)
  })
})

describe('0004 invites, age gate, profiles, consent', () => {
  const user = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

  it('refuses sign-up without a valid, unused invite code', async () => {
    const db = await createDb()
    await db.query(`insert into public.invites (code) values ('GOOD-CODE')`)
    await expect(addUser(db, user(1), { invite_code: 'NOPE-CODE', date_of_birth: '1990-01-01' })).rejects.toThrow(/TK_SIGNUP_INVITE/)
    await addUser(db, user(1), { invite_code: 'good-code', date_of_birth: '1990-01-01' }) // case and spaces don't matter
    await expect(addUser(db, user(2), { invite_code: 'GOOD-CODE', date_of_birth: '1990-01-01' })).rejects.toThrow(/TK_SIGNUP_INVITE/)
  })

  it('refuses a 6th account', async () => {
    const db = await createDb()
    for (let i = 1; i <= 5; i++) await addUser(db, user(i))
    await expect(addUser(db, user(6))).rejects.toThrow(/TK_SIGNUP_FULL/)
  })

  it('refuses anyone under 18', async () => {
    const db = await createDb()
    await db.query(`insert into public.invites (code) values ('TEEN-CODE')`)
    const seventeen = new Date()
    seventeen.setFullYear(seventeen.getFullYear() - 17)
    await expect(
      addUser(db, user(1), { invite_code: 'TEEN-CODE', date_of_birth: seventeen.toISOString().slice(0, 10) }),
    ).rejects.toThrow(/TK_SIGNUP_AGE/)
    await expect(addUser(db, user(1), { invite_code: 'TEEN-CODE' })).rejects.toThrow(/TK_SIGNUP_DOB/)
  })

  it('the sign-up form can check a code first, without revealing who used it', async () => {
    const db = await createDb()
    await db.query(`insert into public.invites (code) values ('FREE-CODE'), ('USED-CODE')`)
    await addUser(db, user(1), { invite_code: 'USED-CODE', date_of_birth: '1990-01-01' })
    const check = (code: string) =>
      asUser(db, null, (q) => q.query<{ r: string }>('select public.check_invite($1) as r', [code])).then((rows) => rows[0]?.r)
    expect(await check('FREE-CODE')).toBe('ok')
    expect(await check('USED-CODE')).toBe('used')
    expect(await check('WHAT-EVER')).toBe('invalid')
    await expect(asUser(db, null, (q) => q.query('select * from public.invites'))).rejects.toThrow(/permission denied/)
  })

  it('creates a profile with the date of birth from sign-up', async () => {
    const db = await createDb()
    await addUser(db, A, { date_of_birth: '1995-06-15' })
    const rows = await asUser(db, A, (q) => q.query<{ d: string }>(`select date_of_birth::text as d from public.profiles`))
    expect(rows).toEqual([{ d: '1995-06-15' }])
  })

  it('keeps consent as an append-only record; the latest decision wins', async () => {
    const db = await createDb()
    await addUser(db, A)
    await addUser(db, B)
    const latestAi = (uid: string) => asUser(db, uid, (q) => q.query<{ c: boolean }>(`select public.has_consent('ai') as c`)).then((r) => r[0]?.c)
    expect(await latestAi(A)).toBe(false) // nothing recorded = no consent
    await asUser(db, A, (q) => q.query(`insert into public.consents (kind, granted, text_version) values ('ai', true, 'v1')`))
    expect(await latestAi(A)).toBe(true)
    await asUser(db, A, (q) => q.query(`insert into public.consents (kind, granted, text_version) values ('ai', false, 'v1')`))
    expect(await latestAi(A)).toBe(false)
    expect(await latestAi(B)).toBe(false) // A's consent says nothing about B
    // History can't be rewritten
    await expect(asUser(db, A, (q) => q.query(`update public.consents set granted = true`))).rejects.toThrow(/permission denied/)
    await expect(asUser(db, A, (q) => q.query(`delete from public.consents`))).rejects.toThrow(/permission denied/)
    expect(await asUser(db, A, (q) => q.query(`select 1 from public.consents`))).toHaveLength(2)
  })

  it('deleting an account removes every row that belongs to it', async () => {
    const db = await createDb()
    await addUser(db, A)
    await asUser(db, A, (q) => q.query(`insert into public.consents (kind, granted, text_version) values ('account', true, 'v1')`))
    await asUser(db, A, (q) => q.query(`insert into public.user_settings (next_workout_index) values (0)`))
    await db.query('delete from auth.users where id = $1', [A])
    const { rows } = await db.query<{ table_name: string }>(
      `select table_name from information_schema.columns where table_schema = 'public' and column_name = 'user_id'`,
    )
    for (const { table_name } of rows) {
      const left = await db.query(`select 1 from public.${table_name} where user_id = $1`, [A])
      expect(left.rows, table_name).toHaveLength(0)
    }
    const invites = await db.query(`select 1 from public.invites where used_by = $1`, [A])
    expect(invites.rows).toHaveLength(0)
  })
})
