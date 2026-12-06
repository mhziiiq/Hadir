// HADIR Phase 2A.4 — step 8: delete the six fictional Auth identities (mapped).
// Runs AFTER phase2a_taskB_cleanup.sql removed dependent profiles. Guarded to
// the disposable project; best-effort per user; safe to re-run; graceful
// exit codes (no abrupt process.exit). Verifies zero users remain.

import { createClient } from '@supabase/supabase-js'
import { readFileSync, existsSync } from 'node:fs'

const env = {}
for (const line of readFileSync(new URL('./.env', import.meta.url), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^([A-Z_]+)=(.*)$/); if (m) env[m[1]] = m[2]
}
const URL_ = env.SUPABASE_URL || env.POC_SUPABASE_URL
const SERVICE = env.SUPABASE_SERVICE_ROLE_KEY || env.POC_SUPABASE_SERVICE_ROLE_KEY

// --- mandatory disposable-project guard ---
const DISPOSABLE_REF = 'yqljstuvhnzamgflnytr'
if (!URL_.includes(DISPOSABLE_REF)) {
  console.error(`ABORT: target is NOT the disposable project (${DISPOSABLE_REF}). No remote operations performed.`)
  process.exitCode = 1
} else {
  const MAP_FILE = new URL('./.identity-map.json', import.meta.url)
  if (!existsSync(MAP_FILE)) {
    console.error('ABORT: .identity-map.json missing - nothing to delete (already cleaned?).')
    process.exitCode = 1
  } else {
    const map = JSON.parse(readFileSync(MAP_FILE, 'utf8'))
    const admin = createClient(URL_, SERVICE, { auth: { persistSession: false } })

    let failures = 0
    for (const key of ['aisyah', 'twin', 'amir', 'balan', 'intan', 'farah']) {
      const id = map[key]?.id
      if (!id) { console.log(`SKIP  ${key} (not in mapping)`); continue }
      const { error } = await admin.auth.admin.deleteUser(id)
      if (error) { console.error(`FAIL  delete ${key}: ${error.message}`); failures++ }
      else console.log(`PASS  deleted ${key} (${id.slice(0, 8)}…)`)
    }

    const { data } = await admin.auth.admin.listUsers({ page: 1, perPage: 200 })
    const remaining = data?.users?.length ?? -1
    console.log(`auth users remaining: ${remaining} (expect 0)`)
    if (failures || remaining !== 0) process.exitCode = 1
  }
}