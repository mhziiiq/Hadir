// HADIR Phase 2A.4 — identity provisioner (rev 2: no uid assumption).
// createUser() generates its own UUIDs — we ACCEPT the returned actual UUIDs,
// persist them to a git-ignored JSON mapping (incrementally, for failure
// recovery); all downstream SQL/JS consumes the mapping.
// Synthetic emails: <random-uuid>@internal.hadir.example — lowercase ASCII,
// unique, and matching the profiles provider_email format CHECK (suffix,
// lowercase, nonempty local part — verified against migration 0003).
// Graceful error handling (process.exitCode, no abrupt process.exit).
// Disposable-project guard; never prints credentials/tokens. UUIDs/emails
// are fictional identifiers and ARE printed for mapping transparency.

import { createClient } from '@supabase/supabase-js'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'

const env = {}
for (const line of readFileSync(new URL('./.env', import.meta.url), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^([A-Z_]+)=(.*)$/); if (m) env[m[1]] = m[2]
}
const URL_ = env.SUPABASE_URL || env.POC_SUPABASE_URL
const SERVICE = env.SUPABASE_SERVICE_ROLE_KEY || env.POC_SUPABASE_SERVICE_ROLE_KEY

const MAP_FILE = new URL('./.identity-map.json', import.meta.url)

const ROLES_NEEDED = [
  { key: 'aisyah', name: 'SDK Aisyah Rahman Fiction' },  // eligible employee (dup name)
  { key: 'twin',   name: 'SDK Aisyah Rahman Fiction' },  // eligible employee, duplicate name
  { key: 'amir',   name: 'SDK Amir Fiction' },           // eligible admin
  { key: 'balan',  name: 'SDK Balan Fiction' },          // SDF eligible admin
  { key: 'intan',  name: 'SDK Intan Fiction' },          // active, unactivated
  { key: 'farah',  name: 'SDK Farah Fiction' },          // deactivated
]

async function main() {
  const admin = createClient(URL_, SERVICE, { auth: { persistSession: false } })
  const map = existsSync(MAP_FILE) ? JSON.parse(readFileSync(MAP_FILE, 'utf8')) : {}

  let failures = 0
  for (const { key, name } of ROLES_NEEDED) {
    try {
      if (map[key]) {
        const { data: u, error } = await admin.auth.admin.getUserById(map[key].id)
        if (!error && u?.user?.email === map[key].email) {
          console.log(`SKIP  ${key} already provisioned (${map[key].id.slice(0, 8)}…)`)
          continue
        }
        delete map[key]  // stale entry: re-provision
      }
      // synthetic email from a fresh random uuid (lowercase ASCII, unique;
      // satisfies both auth uniqueness and profiles_provider_email_format)
      const email = `${crypto.randomUUID()}@internal.hadir.example`
      const { data, error } = await admin.auth.admin.createUser({
        email,
        email_confirm: true,
        user_metadata: { name },
      })
      if (error) throw new Error(`createUser failed: ${error.message}`)
      map[key] = { id: data.user.id, email: data.user.email, name }
      writeFileSync(MAP_FILE, JSON.stringify(map, null, 2))  // incremental persist
      console.log(`PASS  ${key} (${name}) -> ${data.user.id} / ${data.user.email}`)
    } catch (e) {
      console.error(`FAIL  ${key}: ${e.message}`)
      failures++
    }
  }

  if (failures) process.exitCode = 1
  else {
    console.log('all six identities mapped to ' + MAP_FILE.pathname.split('/').pop())
    console.log('next: node generate-taskB-sql.mjs  (generates fixture/deactivation/cleanup SQL with the actual UUIDs)')
  }
}

// --- mandatory disposable-project guard ---
const DISPOSABLE_REF = 'yqljstuvhnzamgflnytr'
if (!URL_.includes(DISPOSABLE_REF)) {
  console.error(`ABORT: target is NOT the disposable project (${DISPOSABLE_REF}). No remote operations performed.`)
  process.exitCode = 1
} else {
  await main()
}