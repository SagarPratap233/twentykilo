// Pushes supabase/migrations to the staging or production database.
// Connection strings come from .env (git-ignored); they are secrets and are never printed.
//   npm run db:staging            apply pending migrations to staging
//   npm run db:staging -- --dry-run   show what would run, change nothing
//   npm run db:prod               same for production, after a typed confirmation
import { spawnSync } from 'node:child_process'
import { createInterface } from 'node:readline/promises'

const target = process.argv[2]
const envVar = { staging: 'SUPABASE_STAGING_DB_URL', prod: 'SUPABASE_PROD_DB_URL' }[target]
if (!envVar) {
  console.error('Usage: npm run db:staging | npm run db:prod  (add -- --dry-run to preview)')
  process.exit(1)
}
const dbUrl = process.env[envVar]
if (!dbUrl) {
  console.error(`${envVar} is not set. Add it to .env (see .env.example).`)
  process.exit(1)
}

const dryRun = process.argv.includes('--dry-run')
if (target === 'prod' && !dryRun) {
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  const answer = await rl.question('This changes the PRODUCTION database. Back it up first.\nType "prod" to continue: ')
  rl.close()
  if (answer.trim() !== 'prod') {
    console.log('Cancelled. Nothing was changed.')
    process.exit(1)
  }
}

console.log(`Pushing migrations to ${target}${dryRun ? ' (dry run)' : ''}…`)
const args = ['supabase', 'db', 'push', '--db-url', dbUrl, ...(dryRun ? ['--dry-run'] : [])]
const result = spawnSync('npx', args, { stdio: 'inherit' })
process.exit(result.status ?? 1)
