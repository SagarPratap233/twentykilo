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

describe('0004 delete my account', () => {
  it('a user can delete only themselves, and nothing of theirs is left', async () => {
    const db = await createDb()
    await addUser(db, A)
    await addUser(db, B)
    await asUser(db, A, (q) => q.query(`insert into public.user_settings (next_workout_index) values (0)`))
    await asUser(db, A, (q) => q.query('select public.delete_my_account()'))
    expect((await db.query('select id from auth.users')).rows).toEqual([{ id: B }])
    expect((await db.query('select 1 from public.profiles where user_id = $1', [A])).rows).toHaveLength(0)
    await expect(asUser(db, null, (q) => q.query('select public.delete_my_account()'))).rejects.toThrow(/permission denied/)
  })
})

describe('owned tables', () => {
  it('"Download my data" covers every table with a user_id', async () => {
    const { OWNED_TABLES } = await import('../domain/ownedTables')
    const db = await createDb()
    const { rows } = await db.query<{ table_name: string }>(
      `select distinct table_name from information_schema.columns where table_schema = 'public' and column_name = 'user_id'`,
    )
    for (const { table_name } of rows) expect(OWNED_TABLES as readonly string[], table_name).toContain(table_name)
  })
})

describe('0005 AI quota', () => {
  const consume = (db: Awaited<ReturnType<typeof createDb>>, uid: string, action: string) =>
    asUser(db, uid, (q) => q.query<{ r: { id: number; remaining: number } }>('select public.consume_ai_quota($1) as r', [action])).then((rows) => rows[0]!.r)

  it('counts down and refuses past the limit', async () => {
    const db = await createDb()
    await addUser(db, A)
    await db.query(`update public.ai_limits set max_calls = 2 where action = 'meal_image'`)
    expect((await consume(db, A, 'meal_image')).remaining).toBe(1)
    expect((await consume(db, A, 'meal_image')).remaining).toBe(0)
    await expect(consume(db, A, 'meal_image')).rejects.toThrow(/TK_AI_LIMIT/)
    // Another action, and another user, have their own allowance
    expect((await consume(db, A, 'meal_text')).remaining).toBe(29)
    await addUser(db, B)
    expect((await consume(db, B, 'meal_image')).remaining).toBe(1)
  })

  it('two calls at the same moment cannot both take the last slot', async () => {
    const db = await createDb()
    await addUser(db, A)
    await db.query(`update public.ai_limits set max_calls = 1 where action = 'import'`)
    const results = await Promise.allSettled([consume(db, A, 'import'), consume(db, A, 'import')])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1)
  })

  it('a failed call gives the slot back; users cannot write or reset their usage', async () => {
    const db = await createDb()
    await addUser(db, A)
    await addUser(db, B)
    await db.query(`update public.ai_limits set max_calls = 1 where action = 'bca'`)
    const { id } = await consume(db, A, 'bca')
    // B can't touch A's row
    await asUser(db, B, (q) => q.query('select public.finish_ai_usage($1, $2, 1, 1, false)', [id, 'x']))
    await expect(consume(db, A, 'bca')).rejects.toThrow(/TK_AI_LIMIT/)
    await asUser(db, A, (q) => q.query(`select public.finish_ai_usage($1, 'claude-sonnet-5-5', 1200, 80, false)`, [id]))
    expect((await consume(db, A, 'bca')).remaining).toBe(0)
    await expect(asUser(db, A, (q) => q.query('delete from public.ai_usage'))).rejects.toThrow(/permission denied/)
    await expect(asUser(db, A, (q) => q.query(`insert into public.ai_usage (action) values ('bca')`))).rejects.toThrow(/permission denied/)
    const status = await asUser(db, A, (q) => q.query<{ action: string; remaining: number }>('select action, remaining from public.ai_quota_status()'))
    expect(status.find((s) => s.action === 'bca')?.remaining).toBe(0)
    expect(status.find((s) => s.action === 'meal_text')?.remaining).toBe(30)
  })
})

describe('0006 imports', () => {
  const IMPORT = '20000000-0000-4000-8000-000000000001'
  const W1 = '30000000-0000-4000-8000-000000000001'
  const W2 = '30000000-0000-4000-8000-000000000002'
  const imp = { id: IMPORT, source_label: 'Strong', header_signature: 'abc', mapping: { layout: 'one_set_per_row' } }
  const workouts = [
    { id: W1, name: 'A', performed_at: '2026-10-01T07:00:00Z', sets: [{ exercise_key: 'squat', weight_g: 60000, reps: 5 }] },
    { id: W2, name: 'B', performed_at: '2026-10-03T07:00:00Z', sets: [{ exercise_key: 'bench', weight_g: 40000, reps: 5 }, { exercise_key: 'bench', weight_g: 40000, reps: 4 }] },
  ]
  const run = (db: Awaited<ReturnType<typeof createDb>>, i: unknown, w: unknown) =>
    asUser(db, A, (q) => q.query<{ n: number }>('select public.import_workouts($1::jsonb, $2::jsonb) as n', [JSON.stringify(i), JSON.stringify(w)])).then((r) => r[0]!.n)

  it('importing the same workouts twice adds nothing; removing the import restores the previous state', async () => {
    const db = await createDb()
    await addUser(db, A)
    // Existing history and progress from before the import
    await asUser(db, A, (q) =>
      q.query(`select public.save_session($1::jsonb, '[]'::jsonb, $2::jsonb, null)`, [
        JSON.stringify({ id: '10000000-0000-4000-8000-000000000001', workout_name: 'Mine', notes: '', duration_s: 60 }),
        JSON.stringify([{ slot_id: '40000000-0000-4000-8000-000000000009', working_weight_g: 50000, fail_streak: 0 }]),
      ]),
    )
    expect(await run(db, imp, workouts)).toBe(2)
    expect(await run(db, { ...imp, id: '20000000-0000-4000-8000-000000000002' }, workouts)).toBe(0)
    expect(await asUser(db, A, (q) => q.query('select 1 from public.workout_sets where workout_id = $1', [W2]))).toHaveLength(2)

    // The import made a program with progress for one slot
    const slot = '40000000-0000-4000-8000-000000000001'
    const program = '50000000-0000-4000-8000-000000000001'
    await asUser(db, A, async (q) => {
      await q.query(`insert into public.programs (id, name, definition) values ($1, 'Imported', $2::jsonb)`, [
        program, JSON.stringify({ workouts: [{ slots: [{ id: slot }] }] }),
      ])
      await q.query(`insert into public.slot_state (slot_id, working_weight_g) values ($1, 60000)`, [slot])
      await q.query(`update public.imports set program_id = $1 where id = $2`, [program, IMPORT])
    })

    await asUser(db, A, (q) => q.query('select public.remove_import($1)', [IMPORT]))
    const names = await asUser(db, A, (q) => q.query<{ workout_name: string }>('select workout_name from public.workouts order by 1'))
    expect(names.map((r) => r.workout_name)).toEqual(['Mine'])
    expect(await asUser(db, A, (q) => q.query('select 1 from public.programs'))).toHaveLength(0)
    const states = await asUser(db, A, (q) => q.query<{ slot_id: string }>('select slot_id from public.slot_state'))
    expect(states.map((s) => s.slot_id)).toEqual(['40000000-0000-4000-8000-000000000009'])
  })

  it("another user can't attach workouts to your import", async () => {
    const db = await createDb()
    await addUser(db, A)
    await addUser(db, B)
    await run(db, imp, [])
    await expect(
      asUser(db, B, (q) => q.query(`insert into public.workouts (id, import_id) values ($1, $2)`, [W1, IMPORT])),
    ).rejects.toThrow(/foreign key|violates/)
  })
})

describe('0009 food', () => {
  it('foods and default measures are readable but not writable by users', async () => {
    const db = await createDb()
    await addUser(db, A)
    const found = await asUser(db, A, (q) => q.query<{ name: string }>(`select name from public.search_foods('phulka')`))
    expect(found[0]?.name).toMatch(/Roti/)
    await expect(asUser(db, A, (q) => q.query(`insert into public.foods (name, source, kcal, protein_g, carbs_g, fat_g) values ('x', 'me', 1, 1, 1, 1)`))).rejects.toThrow(/permission denied/)
    await expect(asUser(db, A, (q) => q.query(`update public.household_measures set grams = 1 where user_id is null`))).resolves.toBeDefined()
    const katori = await asUser(db, A, (q) => q.query<{ grams: string }>(`select grams from public.household_measures where unit = 'katori' and user_id is null and food_id is null`))
    expect(Number(katori[0]?.grams)).toBe(150) // the update above matched nothing: shared rows can't be changed
  })

  it("your own measures are yours alone", async () => {
    const db = await createDb()
    await addUser(db, A)
    await addUser(db, B)
    await asUser(db, A, (q) => q.query(`insert into public.household_measures (user_id, unit, grams) values ($1, 'katori', 180)`, [A]))
    const forB = await asUser(db, B, (q) => q.query(`select 1 from public.household_measures where user_id is not null`))
    expect(forB).toHaveLength(0)
    await expect(asUser(db, B, (q) => q.query(`insert into public.household_measures (user_id, unit, grams) values ($1, 'bowl', 300)`, [A]))).rejects.toThrow(/row-level security/)
  })

  it('a food entry synced twice is stored once', async () => {
    const db = await createDb()
    await addUser(db, A)
    const insert = () =>
      asUser(db, A, (q) => q.query(
        `insert into public.food_entries (id, eaten_at, day, meal, items, kcal, protein_g, carbs_g, fat_g, source)
         values ('60000000-0000-4000-8000-000000000001', now(), current_date, 'lunch', '[{"name":"roti"}]', 240, 7.2, 40, 5.6, 'manual')
         on conflict (id) do nothing`))
    await insert()
    await insert()
    expect(await asUser(db, A, (q) => q.query('select 1 from public.food_entries'))).toHaveLength(1)
  })
})
