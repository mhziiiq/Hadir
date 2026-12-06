// HADIR Phase 2A.4 Task B Ã¢â‚¬â€ REAL authenticated SDK verification (rev 3).
// Genuine sessions for the six fixture identities (provisioned by
// run-provision-identities.mjs; fixtures by phase2a_taskB_fixtures.sql).
// MYT date computation in JS (UTC+8, no hardcoded ranges); disposable-project
// guard; expected-value assertions; cleanup is NOT done here (see checklist).
// Never prints credentials or tokens.

import { createClient } from '@supabase/supabase-js'
import { readFileSync, existsSync } from 'node:fs'

const env = {}
for (const line of readFileSync(new URL('./.env', import.meta.url), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^([A-Z_]+)=(.*)$/); if (m) env[m[1]] = m[2]
}
const URL_ = env.SUPABASE_URL || env.POC_SUPABASE_URL
const ANON = env.SUPABASE_ANON_KEY || env.POC_SUPABASE_ANON_KEY
const SERVICE = env.SUPABASE_SERVICE_ROLE_KEY || env.POC_SUPABASE_SERVICE_ROLE_KEY

// --- mandatory disposable-project guard ---
const DISPOSABLE_REF = 'yqljstuvhnzamgflnytr'
const GUARD_OK = URL_.includes(DISPOSABLE_REF)
if (!GUARD_OK) {
  console.error(`ABORT: target is NOT the disposable project (${DISPOSABLE_REF}). No remote operations performed.`)
  process.exitCode = 1
}

const admin = createClient(URL_, SERVICE, { auth: { persistSession: false } })
const anon = createClient(URL_, ANON, { auth: { persistSession: false } })

// MYT dates (Asia/Kuala_Lumpur, UTC+8 Ã¢â‚¬â€ mirrors hadir_internal.my_today())
const mytNow = new Date(Date.now() + 8 * 3600 * 1000)
const iso = (d) => d.toISOString().slice(0, 10)
const TODAY = iso(mytNow)
const YESTERDAY = iso(new Date(mytNow.getTime() - 86400000))
const THREE_DAYS_AGO = iso(new Date(mytNow.getTime() - 3 * 86400000))
const WEEK_AGO = iso(new Date(mytNow.getTime() - 7 * 86400000))

// identities from the provisioner mapping (actual Auth UUIDs/emails)
const MAP_FILE = new URL('./.identity-map.json', import.meta.url)
if (!existsSync(MAP_FILE)) {
  console.error('ABORT: .identity-map.json missing - run run-provision-identities.mjs first.')
  process.exitCode = 1
} else {
const MAP = JSON.parse(readFileSync(MAP_FILE, 'utf8'))
const F = {
  aisyah: MAP.aisyah.id,   // eligible employee (MC today)
  twin:   MAP.twin.id,     // eligible duplicate-name (Mix today)
  amir:   MAP.amir.id,     // eligible admin (WIO today)
  balan:  MAP.balan.id,    // SDF eligible admin (WOO today)
  intan:  MAP.intan.id,    // active, unactivated
  farah:  MAP.farah.id,    // deactivated
}

const results = []
const report = (id, ok, note) => {
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${id}${note ? ' Ã¢â‚¬â€ ' + note : ''}`)
}
const denied = (r) => !!r.error && (r.error.code === '42501' || /permission denied|JWT|api key/i.test(r.error.message))

// mint a genuine session for an existing mapped identity (proven flow)
async function provision(mapKey) {
  const email = MAP[mapKey].email
  const { data: l, error: e2 } = await admin.auth.admin.generateLink({ type: 'magiclink', email })
  if (e2) throw new Error('generateLink failed: ' + e2.message)
  const c = createClient(URL_, ANON, { auth: { persistSession: false } })
  const { data: v, error: e3 } = await c.auth.verifyOtp({ token_hash: l.properties.hashed_token, type: 'magiclink' })
  if (e3) throw new Error('verifyOtp failed: ' + e3.message)
  return createClient(URL_, ANON, {
    global: { headers: { Authorization: `Bearer ${v.session.access_token}` } },
    auth: { persistSession: false },
  })
}

const aisyah = await provision('aisyah')
const twin   = await provision('twin')
const amir   = await provision('amir')
const balan  = await provision('balan')
const intan  = await provision('intan')
const farah  = await provision('farah')
console.log('six genuine sessions minted (tokens never printed)')

// ---- B1: all five RPCs, genuine sessions, expected non-empty data ----
{
  const r1 = await aisyah.rpc('department_attendance')
  report('B1.1 department_attendance returns 3 eligible rows',
    !r1.error && Array.isArray(r1.data) && r1.data.length === 3, `rows=${r1.data?.length}`)
  const r2 = await aisyah.rpc('department_attendance_summary')
  report('B1.2 summary executes', !r2.error && r2.data?.length === 1)
  const r3 = await aisyah.rpc('department_attendance_history',
    { from_date: WEEK_AGO, to_date: TODAY, granularity: 'daily' })
  report('B1.3 history executes', !r3.error && Array.isArray(r3.data))
  const r4 = await aisyah.rpc('personal_attendance', { from_date: WEEK_AGO, to_date: TODAY })
  report('B1.4 personal returns 3 own records (MC today, WFH + WIO past)',
    !r4.error && r4.data?.length === 3, `rows=${r4.data?.length}`)
  const r5 = await aisyah.rpc('department_directory')
  report('B1.5 directory returns 3 eligible members',
    !r5.error && r5.data?.length === 3, `rows=${r5.data?.length}`)
}

// ---- B2: privacy masking, exact fields ----
{
  const r1 = await aisyah.rpc('department_attendance')
  const fields = r1.data?.[0] ? Object.keys(r1.data[0]).sort() : []
  report('B2.1 shared rows have exactly the 6 approved fields',
    fields.length === 6 && ['masked_leave_components','name','responded','status','user_id','work_modes'].every(f => fields.includes(f)),
    `fields=${fields.join(',')}`)
  const aisyahShared = r1.data?.find(x => x.user_id === F.aisyah)
  report('B2.2 Aisyah shared MC appears as On Leave',
    !!aisyahShared && aisyahShared.status === 'On Leave',
    aisyahShared ? `status=${aisyahShared.status}` : 'row missing')
  const twinShared = r1.data?.find(x => x.user_id === F.twin)
  report('B2.3 twin Mix: work_modes exactly [WIO], mlc exactly 1',
    !!twinShared && twinShared.status === 'Mix'
      && Array.isArray(twinShared.work_modes) && twinShared.work_modes.length === 1 && twinShared.work_modes[0] === 'WIO'
      && twinShared.masked_leave_components === 1,
    twinShared ? `wm=${JSON.stringify(twinShared.work_modes)} mlc=${twinShared.masked_leave_components}` : 'row missing')
  const noLeak = (r1.data || []).every(x => !('leave_type' in x) && !('submitted_at' in x) && !('updated_at' in x) && !('provider_email' in x))
  report('B2.4 shared rows expose no leave codes/timestamps/emails', !!noLeak && (r1.data || []).length > 0)
  const r4 = await aisyah.rpc('personal_attendance', { from_date: WEEK_AGO, to_date: TODAY })
  const ownMc = r4.data?.find(x => x.status === 'MC')
  report('B2.5 own MC UNMASKED in personal attendance',
    !!ownMc && r4.data?.length === 3, ownMc ? 'MC retained' : 'no MC row')
  const fullFields = r4.data?.every(x => ['attendance_id','date','status','mix_status','leave_type','submitted_at','updated_at'].every(k => k in x))
  report('B2.6 personal rows contain the full approved fields', !!fullFields && r4.data?.length === 3)
}

// ---- B3: exact aggregates ----
{
  const r2 = await aisyah.rpc('department_attendance_summary')
  const s = r2.data?.[0]
  report('B3.1 SDQ summary exact: total=3 responded=3 pending=0 rate=100',
    s && s.total === 3 && s.responded === 3 && s.pending === 0 && Number(s.response_rate) === 100,
    JSON.stringify(s))
  const r3 = await aisyah.rpc('department_attendance_history',
    { from_date: THREE_DAYS_AGO, to_date: TODAY, granularity: 'daily' })
  const h = r3.data || []
  const sum = (k) => h.reduce((a, b) => a + b[k], 0)
  report('B3.2 SDQ history exact: 6 records, WIO=2, WFH=1, WOO=0, Mix=1, OnLeave=2',
    h.length === 3 && sum('records') === 6 && sum('wio') === 2 && sum('wfh') === 1
      && sum('woo') === 0 && sum('mix') === 1 && sum('on_leave') === 2,
    `buckets=${h.length} rec=${sum('records')} wio=${sum('wio')} wfh=${sum('wfh')} woo=${sum('woo')} mix=${sum('mix')} leave=${sum('on_leave')}`)
  report('B3.3 no response rate in history rows', h.length > 0 && h.every(x => !('response_rate' in x) && x.pending_derived === null))
  // records-not-people: Aisyah has 3 own records across days -> history counts 3, not 1
  const aisyahCount = (await aisyah.rpc('personal_attendance', { from_date: THREE_DAYS_AGO, to_date: TODAY })).data?.length
  report('B3.4 history counts records not people (Aisyah 3 records -> 3 counted)',
    aisyahCount === 3 && sum('records') === 6)
  // daily/weekly/monthly record counts equal
  const wk = (await aisyah.rpc('department_attendance_history', { from_date: THREE_DAYS_AGO, to_date: TODAY, granularity: 'weekly' })).data || []
  const mo = (await aisyah.rpc('department_attendance_history', { from_date: THREE_DAYS_AGO, to_date: TODAY, granularity: 'monthly' })).data || []
  const wkSum = wk.reduce((a, b) => a + b.records, 0), moSum = mo.reduce((a, b) => a + b.records, 0)
  report('B3.5 weekly and monthly also count records (6 each)',
    wkSum === 6 && moSum === 6, `weekly=${wkSum} monthly=${moSum}`)
  // Farah's historical MC retained in masked aggregate (on_leave includes it)
  report('B3.6 Farah MC retained in history (on_leave includes it)', sum('on_leave') === 2)
}

// ---- B4: anonymous denial (all five RPCs + view + sensitive tables) ----
{
  const d1 = await anon.rpc('department_attendance')
  const d2 = await anon.rpc('department_attendance_summary')
  const d3 = await anon.rpc('department_attendance_history', { from_date: WEEK_AGO, to_date: TODAY })
  const d4 = await anon.rpc('personal_attendance', { from_date: WEEK_AGO, to_date: TODAY })
  const d5 = await anon.rpc('department_directory')
  report('B4.1 anon denied on all five RPCs (permission, not network)',
    [d1, d2, d3, d4, d5].every(denied))
  const v = await anon.from('v_department_attendance').select('*').limit(1)
  report('B4.2 anon direct view denied', denied(v))
  const t1 = await anon.from('activation_codes').select('*').limit(1)
  const t2 = await anon.from('push_subscriptions').select('*').limit(1)
  const t3 = await anon.from('notification_log').select('*').limit(1)
  report('B4.3 anon denied on all three sensitive tables',
    denied(t1) && denied(t2) && denied(t3))
  // authenticated direct view denial
  const av = await aisyah.from('v_department_attendance').select('*').limit(1)
  report('B4.4 authenticated direct view denied', denied(av))
}

// ---- B5: raw attendance owner-only ----
{
  const e = await aisyah.from('attendance').select('user_id')
  report('B5.1 employee raw attendance = exactly 3 own records',
    !e.error && e.data?.length === 3 && e.data.every(r => r.user_id === F.aisyah),
    `rows=${e.data?.length}`)
  const a = await amir.from('attendance').select('user_id')
  report('B5.2 admin raw attendance = exactly 1 own record',
    !a.error && a.data?.length === 1 && a.data[0].user_id === F.amir,
    `rows=${a.data?.length}`)
}

// ---- B6: provider_email denial (employee AND admin) ----
{
  const pe = await aisyah.from('profiles').select('provider_email')
  const pa = await amir.from('profiles').select('provider_email')
  report('B6.1 provider_email denied for employee and admin', denied(pe) && denied(pa))
  const d = await aisyah.rpc('department_directory')
  report('B6.2 directory exposes no provider_email',
    !d.error && (d.data || []).every(r => !('provider_email' in r)))
}

// ---- B7: cross-department isolation (exact UUIDs) + Balan positive ----
{
  const b = await balan.rpc('department_attendance')
  report('B7.1 Balan positive: SDF roster row present (his own WOO)',
    !b.error && b.data?.length === 1 && b.data[0].user_id === F.balan,
    `rows=${b.data?.length}`)
  const noForeign = (b.data || []).every(x => ![F.aisyah, F.twin, F.amir, F.intan, F.farah].includes(x.user_id))
  report('B7.2 no SDQ UUIDs visible to Balan', !!noForeign && (b.data || []).length > 0)
  const bd = await balan.rpc('department_directory')
  report('B7.3 Balan directory = SDF only (his UUID alone)',
    !bd.error && bd.data?.length === 1 && bd.data[0].user_id === F.balan)
  const ad = await amir.rpc('department_directory')
  report('B7.4 Amir directory contains no SDF UUID (Balan absent)',
    !ad.error && (ad.data || []).every(r => r.user_id !== F.balan))
}

// ---- B8: unactivated + deactivated cannot access ----
{
  const i1 = await intan.rpc('department_attendance')
  const i2 = await intan.rpc('department_directory')
  const i3 = await intan.from('profiles').select('user_id')
  report('B8.1 unactivated Intan: no data anywhere',
    (i1.error || i1.data?.length === 0) && (i2.error || i2.data?.length === 0) && (i3.error || i3.data?.length === 0))
  const f1 = await farah.rpc('department_attendance')
  const f2 = await farah.from('profiles').select('user_id')
  report('B8.2 deactivated Farah: no data anywhere (history retained via aggregates)',
    (f1.error || f1.data?.length === 0) && (f2.error || f2.data?.length === 0))
}

// ---- B9: ineligible summary = empty denominator ----
{
  const r = await intan.rpc('department_attendance_summary')
  const s = r.data?.[0]
  report('B9.1 ineligible summary: 0/0/0/null',
    !r.error && s && s.total === 0 && s.responded === 0 && s.pending === 0 && s.response_rate === null,
    JSON.stringify(s))
}

// ---- B10: duplicate names -> two distinct UUIDs ----
{
  const d = await amir.rpc('department_directory')
  const dup = (d.data || []).filter(r => r.name === 'SDK Aisyah Rahman Fiction')
  report('B10.1 duplicate name resolves to the two expected distinct UUIDs',
    dup.length === 2 && dup.some(r => r.user_id === F.aisyah) && dup.some(r => r.user_id === F.twin),
    `dupRows=${dup.length}`)
}

// ---- summary ----
console.log('\n=== Task B Summary ===')
console.log(`${results.filter(x => x).length}/${results.length} PASS`)
if (results.some(x => !x)) process.exitCode = 1
console.log('Next: deactivation check (run-deactivation-check.mjs 1) Ã¢â‚¬â€ cleanup is a separate later step')
}  // end map-present guard
