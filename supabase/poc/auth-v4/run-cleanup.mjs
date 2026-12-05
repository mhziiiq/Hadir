// HADIR Phase 1D closure — disposable-project cleanup (approved).
// Deletes the two fictional auth users, poc_notes table and poc_set_active
// function in the Hadir-Auth-PoC project ONLY. Sanitised output.
// The Hadir production project is never contacted. The project itself is kept.

import { createClient } from '@supabase/supabase-js'
import { readFileSync } from 'node:fs'

const env = {}
for (const line of readFileSync(new URL('./.env', import.meta.url), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^([A-Z_]+)=(.*)$/); if (m) env[m[1]] = m[2]
}
const URL_ = env.POC_SUPABASE_URL || env.SUPABASE_URL
const ANON = env.POC_SUPABASE_ANON_KEY || env.SUPABASE_ANON_KEY
const SERVICE = env.POC_SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_ROLE_KEY
const { a: uuidA, b: uuidB } = JSON.parse(
  readFileSync(new URL('./.poc-uuids.json', import.meta.url), 'utf8'))

const admin = createClient(URL_, SERVICE, { auth: { persistSession: false } })
const results = []
const report = (id, ok, note) => {
  results.push({ id, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${id}${note ? ' — ' + note : ''}`)
}

// 1. Delete fictional auth users (disposable project only).
for (const [label, uuid] of [['user A', uuidA], ['user B', uuidB]]) {
  const { error } = await admin.auth.admin.deleteUser(uuid)
  report(`deleteUser ${label}`, !error, error ? error.message : 'fictional identity removed')
}

// 2/3. Drop poc_set_active and poc_notes. DDL is not possible via PostgREST;
// attempt RPC-free verification of absence afterwards. The drop itself must
// run in the SQL editor (documented); we VERIFY state from here:
//   - auth users gone (listUsers no longer contains the UUIDs)
//   - table/function removal verified via the follow-up SQL editor step.

let page = 1
let found = false
for (;;) {
  const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 })
  if (error) { report('listUsers verification', false, error.message); break }
  if (data.users.some(u => u.id === uuidA || u.id === uuidB)) { found = true; break }
  if (data.users.length < 200) break
  page++
}
report('auth users verified absent', !found)

console.log('\nSQL editor step required for DDL cleanup (disposable project):')
console.log(`  drop function if exists public.poc_set_active(uuid, boolean);
  drop table if exists public.poc_notes;`)
console.log('\nSummary:', results.filter(r => r.ok).length + '/' + results.length, 'checks passed')
if (results.some(r => !r.ok)) process.exit(1)
