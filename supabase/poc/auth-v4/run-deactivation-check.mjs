
// HADIR Phase 2A.4 - Immediate deactivation verification.
// Phase 1: establish eligible access and cache the access token.
// Phase 2: verify immediate denial using the exact same token.

import { createClient } from '@supabase/supabase-js'
import {
  readFileSync,
  writeFileSync,
  unlinkSync,
  existsSync,
} from 'node:fs'

const env = {}

for (const line of readFileSync(
  new URL('./.env', import.meta.url), 'utf8'
).split(/\r?\n/)) {
  const m = line.match(/^([A-Z_]+)=(.*)$/)
  if (m) env[m[1]] = m[2]
}

const URL_ = env.SUPABASE_URL || env.POC_SUPABASE_URL
const ANON = env.SUPABASE_ANON_KEY || env.POC_SUPABASE_ANON_KEY
const SERVICE =
  env.SUPABASE_SERVICE_ROLE_KEY ||
  env.POC_SUPABASE_SERVICE_ROLE_KEY

const DISPOSABLE_REF = 'yqljstuvhnzamgflnytr'
const EXPECTED_ORIGIN =
  `https://${DISPOSABLE_REF}.supabase.co`

const TOKEN_FILE = new URL('./.deact-token.tmp', import.meta.url)
const MAP_FILE = new URL('./.identity-map.json', import.meta.url)
const phase = process.argv[2]

const today = new Date(Date.now() + 8 * 60 * 60 * 1000)
  .toISOString().slice(0, 10)

const fromDate = new Date(Date.now() - 7 * 86400000 + 8 * 3600000)
  .toISOString().slice(0, 10)

const dateRange = {
  from_date: fromDate,
  to_date: today,
}

function clientWith(token) {
  return createClient(URL_, ANON, {
    global: {
      headers: { Authorization: `Bearer ${token}` },
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  })
}

async function mintSession(email) {
  const admin = createClient(URL_, SERVICE, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  })

  const { data: link, error } =
    await admin.auth.admin.generateLink({
      type: 'magiclink',
      email,
    })

  if (error) {
    throw new Error('generateLink failed: ' + error.message)
  }

  const client = createClient(URL_, ANON, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  })

  const { data, error: otpError } =
    await client.auth.verifyOtp({
      token_hash: link.properties.hashed_token,
      type: 'magiclink',
    })

  if (otpError || !data?.session?.access_token) {
    throw new Error(
      'verifyOtp failed: ' +
      (otpError?.message || 'missing session')
    )
  }

  return data.session.access_token
}

async function verifyIdentity(client, token, userId) {
  const { data, error } = await client.auth.getUser(token)
  return !error && data?.user?.id === userId
}

async function readProtectedData(client) {
  return {
    attendance: await client.rpc('department_attendance'),
    summary: await client.rpc('department_attendance_summary'),
    history: await client.rpc('department_attendance_history', {
      ...dateRange,
      granularity: 'daily',
    }),
    personal: await client.rpc('personal_attendance', dateRange),
    directory: await client.rpc('department_directory'),
    raw: await client.from('attendance').select('user_id'),
    profiles: await client.from('profiles').select('user_id'),
  }
}

function report(label, ok) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`)
  return Boolean(ok)
}

function hasRows(result) {
  return !result.error &&
    Array.isArray(result.data) &&
    result.data.length > 0
}

function containsUser(result, userId) {
  return hasRows(result) &&
    result.data.some(row => row.user_id === userId)
}

function blocked(result) {
  if (result.error) {
    return result.error.code === '42501'
  }

  return Array.isArray(result.data) &&
    result.data.length === 0
}

async function main() {
  // Mandatory project guard before any remote operation.
  if (!URL_ || new URL(URL_).origin !== EXPECTED_ORIGIN) {
    throw new Error('ABORT: target is not the disposable project')
  }

  if (!ANON || !SERVICE) {
    throw new Error('Missing required Supabase credentials')
  }

  if (!['1', '2'].includes(phase)) {
    throw new Error(
      'Usage: node run-deactivation-check.mjs <1|2>'
    )
  }

  if (!existsSync(MAP_FILE)) {
    throw new Error('Identity mapping missing')
  }

  const map = JSON.parse(readFileSync(MAP_FILE, 'utf8'))
  const twin = map.twin

  if (!twin?.id || !twin?.email) {
    throw new Error('Twin identity missing from mapping')
  }

  if (phase === '1') {
    if (existsSync(TOKEN_FILE)) {
      throw new Error(
        'Token file already exists. Inspect previous test state.'
      )
    }

    const token = await mintSession(twin.email)
    const client = clientWith(token)
    const results = await readProtectedData(client)

    const checks = [
      report('JWT valid and identity matches',
        await verifyIdentity(client, token, twin.id)),
      report('Eligible shared attendance',
        containsUser(results.attendance, twin.id)),
      report('Eligible summary',
        hasRows(results.summary) &&
        results.summary.data[0].total === 3),
      report('Eligible department history',
        hasRows(results.history)),
      report('Eligible personal attendance',
        hasRows(results.personal)),
      report('Eligible directory',
        containsUser(results.directory, twin.id)),
      report('Eligible raw attendance',
        containsUser(results.raw, twin.id)),
      report('Eligible profile access',
        containsUser(results.profiles, twin.id)),
    ]

    if (!checks.every(Boolean)) {
      throw new Error('Phase 1 failed. Do not deactivate.')
    }

    writeFileSync(TOKEN_FILE, token, { flag: 'wx' })

    console.log('\nPHASE 1 PASS: 8/8')
    console.log('Token cached securely for this local test; never printed.')
    console.log('Next: execute phase2a_deactivate.sql')

  } else {
    if (!existsSync(TOKEN_FILE)) {
      throw new Error('Token file missing. Run phase 1 first.')
    }

    const token = readFileSync(TOKEN_FILE, 'utf8').trim()
    const client = clientWith(token)

    const valid = await verifyIdentity(client, token, twin.id)

    if (!report('Original JWT still valid; identity matches', valid)) {
      throw new Error(
        'Inconclusive: original token invalid or expired'
      )
    }

    const results = await readProtectedData(client)
    const s = results.summary.data?.[0]

    const checks = [
      valid,
      report('Shared attendance blocked',
        blocked(results.attendance)),
      report('Summary contains no protected data',
        !results.summary.error &&
        results.summary.data?.length === 1 &&
        s?.total === 0 &&
        s?.responded === 0 &&
        s?.pending === 0 &&
        s?.response_rate === null),
      report('Department history blocked',
        blocked(results.history)),
      report('Personal attendance blocked',
        blocked(results.personal)),
      report('Directory blocked',
        blocked(results.directory)),
      report('Raw attendance blocked',
        blocked(results.raw)),
      report('Profile access blocked',
        blocked(results.profiles)),
    ]

    if (!checks.every(Boolean)) {
      throw new Error(
        'Phase 2 failed. Token retained for investigation.'
      )
    }

    unlinkSync(TOKEN_FILE)

    console.log('\nPHASE 2 PASS: 8/8')
    console.log('Same valid token, protected data access blocked.')
    console.log('Temporary token file removed.')
    console.log('Next: database fixture cleanup.')
  }
}

try {
  await main()
} catch (error) {
  console.error('FAIL:', error.message)
  process.exitCode = 1
}
