// Mock data layer standing in for Supabase.
// API shape mirrors the planned backend (Users, Attendance, Settings tables with a
// unique user_id+date constraint and department scoping) so swapping to the real
// Supabase client later only means replacing the function bodies.

const USERS_KEY = 'hadir_users'
const ATTENDANCE_KEY = 'hadir_attendance'
const SETTINGS_KEY = 'hadir_settings'
const SESSION_KEY = 'hadir_session'
const ACTIVATION_KEY = 'hadir_activation_codes'

const ACTIVATION_VALIDITY = 24 * 60 * 60 * 1000

// Status model from the UI concept: Pending is system-derived, never selectable.
export const WORK_STATUSES = ['WIO', 'WOO', 'WFH']
export const ALL_STATUSES = ['WIO', 'WOO', 'WFH', 'Mix', 'On Leave', 'MC']

export const STATUS_LABELS = {
  WIO: 'Working in Office',
  WOO: 'Working Out of Office',
  WFH: 'Working from Home',
  Mix: 'Mixed arrangement',
  'On Leave': 'Specify leave type',
  MC: 'Medical Leave',
}

const DEFAULT_USERS = [
  { user_id: 'u1', name: 'Aisyah Rahman', email: 'aisyah@hadir.app', role: 'admin', department: 'DQS', active: true },
  { user_id: 'u2', name: 'Aina Rahman', email: 'aina@hadir.app', role: 'employee', department: 'DQS', active: true },
  { user_id: 'u3', name: 'Daniel Lim', email: 'daniel@hadir.app', role: 'employee', department: 'DQS', active: true },
  { user_id: 'u4', name: 'Farah Aziz', email: 'farah@hadir.app', role: 'employee', department: 'DQS', active: true },
  { user_id: 'u5', name: 'Amir Hassan', email: 'amir@hadir.app', role: 'employee', department: 'DQS', active: true },
]

const DEFAULT_SETTINGS = {
  reminders_enabled: true,
  reminder_time: '08:00',
  followup_time: '09:30',
  summary_time: '10:00',
  working_days: [1, 2, 3, 4, 5],
  departments: ['DQS'],
}

function seed() {
  // Bump when the demo data model changes so stale localStorage is replaced.
  const DATA_VERSION = '2'
  if (localStorage.getItem('hadir_data_version') !== DATA_VERSION) {
    localStorage.removeItem(USERS_KEY)
    localStorage.removeItem(ATTENDANCE_KEY)
    localStorage.removeItem(SETTINGS_KEY)
    localStorage.setItem('hadir_data_version', DATA_VERSION)
  }
  if (!localStorage.getItem(USERS_KEY)) {
    localStorage.setItem(USERS_KEY, JSON.stringify(DEFAULT_USERS))
  }
  if (!localStorage.getItem(SETTINGS_KEY)) {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(DEFAULT_SETTINGS))
  }
  if (!localStorage.getItem(ATTENDANCE_KEY)) {
    const today = malaysiaToday()
    const yesterday = shiftDate(today, -1)
    const demo = [
      rec('u2', today, 'WIO', '08:02'),
      rec('u3', today, 'Mix', '08:20', { modes: ['WIO', 'WFH'] }),
      rec('u4', today, 'On Leave', '07:55', { leave_type: 'AL' }),
      // u5 intentionally absent today -> pending
      rec('u2', yesterday, 'WIO', '08:10'),
      rec('u3', yesterday, 'WFH', '08:35'),
      rec('u4', yesterday, 'WIO', '08:05'),
      rec('u5', yesterday, 'WOO', '09:12'),
    ]
    localStorage.setItem(ATTENDANCE_KEY, JSON.stringify(demo))
  }
}

function rec(user_id, date, status, time, extra = {}) {
  return {
    attendance_id: 'a' + user_id + date + status.replace(/\s/g, ''),
    user_id,
    date,
    status,
    ...extra,
    submitted_at: `${date}T${time}:00+08:00`,
  }
}

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key)
    return raw ? JSON.parse(raw) : fallback
  } catch {
    return fallback
  }
}

function write(key, value) {
  localStorage.setItem(key, JSON.stringify(value))
}
seed()

// ---- Dates (Malaysia, UTC+8) ----

export function malaysiaToday() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10)
}

export function shiftDate(date, days) {
  return new Date(new Date(date + 'T00:00+08:00').getTime() + days * 86400 * 1000)
    .toISOString()
    .slice(0, 10)
}

// ---- Auth (magic-link simulation) ----

export function requestMagicLink(email) {
  const normalizedEmail = email.trim().toLowerCase()

  const demoAccount = DEFAULT_USERS.find(
    (u) => u.email.toLowerCase() === normalizedEmail
  )

  if (!demoAccount) {
    throw new Error(
      'Please activate your account using the code provided by your admin.'
    )
  }

  const user = read(USERS_KEY, []).find(
    (u) =>
      u.user_id === demoAccount.user_id &&
      u.email.toLowerCase() === normalizedEmail &&
      u.active !== false
  )

  if (!user) {
    throw new Error(
      'This demo account is unavailable.'
    )
  }

  write(SESSION_KEY, {
    user_id: user.user_id,
    issued_at: new Date().toISOString(),
  })

  return user
}

export function getSession() {
  const session = read(SESSION_KEY, null)

  if (!session) return null

  return read(USERS_KEY, []).find(
    (u) =>
      u.user_id === session.user_id &&
      u.active !== false &&
      u.activated !== false
  ) || null
}

export function signOut() {
  localStorage.removeItem(SESSION_KEY)
}

// ---- Attendance ----

export function getTodayRecord(userId) {
  return read(ATTENDANCE_KEY, []).find((r) => r.user_id === userId && r.date === malaysiaToday()) || null
}

// One record per employee per day (unique user_id + date): insert or update.
export function submitAttendance(userId, payload) {
  const records = read(ATTENDANCE_KEY, [])
  const today = malaysiaToday()
  const existing = records.find((r) => r.user_id === userId && r.date === today)
  const data = { ...payload, submitted_at: new Date().toISOString() }
  if (existing) {
    Object.assign(existing, data)
    write(ATTENDANCE_KEY, records)
    return existing
  }
  const record = { attendance_id: 'a' + Date.now(), user_id: userId, date: today, ...data }
  records.push(record)
  write(ATTENDANCE_KEY, records)
  return record
}

export function getAttendanceByDate(date, department) {
  const users = read(USERS_KEY, []).filter((u) => !department || u.department === department)
  const ids = new Set(users.map((u) => u.user_id))
  return read(ATTENDANCE_KEY, []).filter((r) => r.date === date && ids.has(r.user_id))
}

export function getAttendanceRange(from, to, department) {
  const users = read(USERS_KEY, []).filter((u) => !department || u.department === department)
  const ids = new Set(users.map((u) => u.user_id))
  return read(ATTENDANCE_KEY, [])
    .filter((r) => (!from || r.date >= from) && (!to || r.date <= to) && ids.has(r.user_id))
    .sort((a, b) => (a.date < b.date ? 1 : -1))
}

export function getAttendanceForUser(userId, from, to) {
  return getAttendanceRange(from, to).filter((r) => r.user_id === userId)
}

// ---- Users ----

export function getUsers(department) {
  return read(USERS_KEY, []).filter((u) => !department || u.department === department)
}

export function addMember({
  name,
  email,
  role = 'employee',
  department,
}) {
  const users = read(USERS_KEY, [])

  if (
    users.some(
      (u) => u.email.toLowerCase() === email.toLowerCase()
    )
  ) {
    throw new Error(
      'A member with this email already exists.'
    )
  }

  const user = {
    user_id: 'u' + crypto.randomUUID(),
    name,
    email,
    role,
    department,
    active: true,
    activated: false,
    activated_at: null,
  }

  users.push(user)
  write(USERS_KEY, users)

  return user
}

export function updateMember(userId, patch) {
  const users = read(USERS_KEY, [])
  const u = users.find((x) => x.user_id === userId)
  if (u) Object.assign(u, patch)
  write(USERS_KEY, users)
  return u
}

export function deactivateMember(userId) {
  requireActivationAdmin(userId)

  updateMember(userId, { active: false })

  const records = read(ACTIVATION_KEY, [])

  write(
    ACTIVATION_KEY,
    records.filter(
      (record) => record.user_id !== userId
    )
  )
}

// ---- Activation codes (mock only) ----

function createActivationCode(name) {
  const words = name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z\s]/g, '')
    .split(/\s+/)
    .filter(Boolean)

  const prefix = (
    words.length >= 2
      ? words[0][0] + words[1][0]
      : (words[0] || '').slice(0, 2)
  ).padEnd(2, 'X')

  const values = crypto.getRandomValues(
    new Uint32Array(1)
  )

  const numbers = String(
    values[0] % 10000
  ).padStart(4, '0')

  return `${prefix}${numbers}`
}

function requireActivationAdmin(userId) {
  const admin = getSession()

  if (
    !admin ||
    admin.role !== 'admin' ||
    admin.active === false
  ) {
    throw new Error('Administrator access required.')
  }

  const member = read(USERS_KEY, []).find(
    (u) => u.user_id === userId
  )

  if (
    !member ||
    member.active === false ||
    member.role !== 'employee' ||
    member.department !== admin.department
  ) {
    throw new Error('You cannot manage this account.')
  }

  return member
}

export function getActivationStatus(userId) {
  const member = requireActivationAdmin(userId)

  const activation = read(ACTIVATION_KEY, []).find(
    (record) => record.user_id === userId
  )

  if (activation && !activation.used_at) {
    const expired =
      Date.now() >=
      new Date(activation.expires_at).getTime()

    return {
      status: expired ? 'expired' : 'pending',
      expires_at: activation.expires_at,
    }
  }

  const isDemoAccount = DEFAULT_USERS.some(
    (u) => u.user_id === member.user_id
  )

  if (
    member.activated === true ||
    (member.activated === undefined && isDemoAccount)
  ) {
    return {
      status: 'activated',
      activated_at: member.activated_at || null,
    }
  }

  return {
    status: 'not_activated',
  }
}

export function generateActivationCode(userId) {
  const member = requireActivationAdmin(userId)

  const records = read(ACTIVATION_KEY, [])

  let code
  let attempts = 0

  do {
    code = createActivationCode(member.name)
    attempts += 1

    if (attempts > 1000) {
      throw new Error(
        'Unable to generate a unique code. Try again.'
      )
    }
  } while (
    records.some((record) => record.code === code)
  )

  const now = new Date()

  const activation = {
    activation_id: crypto.randomUUID(),
    user_id: member.user_id,
    department: member.department,
    code,
    created_at: now.toISOString(),
    expires_at: new Date(
      now.getTime() + ACTIVATION_VALIDITY
    ).toISOString(),
    used_at: null,
  }

  const updatedRecords = records.filter(
    (record) => record.user_id !== userId
  )

  updatedRecords.push(activation)

  write(ACTIVATION_KEY, updatedRecords)

  return {
    code: activation.code,
    expires_at: activation.expires_at,
  }
}

export function redeemActivationCode(inputCode) {
  const code = String(inputCode || '')
    .trim()
    .toUpperCase()

  // Validate the activation code format.
  if (!/^[A-Z]{2}[0-9]{4}$/.test(code)) {
    throw new Error(
      'Enter a valid activation code, for example TE4821.'
    )
  }

  const records = read(ACTIVATION_KEY, [])

  const activation = records.find(
    (record) => record.code === code
  )

  // Invalid or replaced code.
  if (!activation) {
    throw new Error(
      'Invalid or replaced activation code. Contact your admin.'
    )
  }

  // Prevent reuse of an activation code.
  if (activation.used_at) {
    throw new Error(
      'This activation code has already been used. Contact your admin for a new code.'
    )
  }

  // Check the 24-hour expiry.
  if (
    Date.now() >=
    new Date(activation.expires_at).getTime()
  ) {
    throw new Error(
      'This activation code has expired. Ask your admin for a new code.'
    )
  }

  const users = read(USERS_KEY, [])

  const user = users.find(
    (u) => u.user_id === activation.user_id
  )

  // Check account eligibility.
  if (
    !user ||
    user.active === false ||
    user.role !== 'employee' ||
    user.department !== activation.department
  ) {
    throw new Error(
      'This account is unavailable. Please contact your admin.'
    )
  }

  const now = new Date().toISOString()

  // Mark the employee account as activated.
  user.activated = true
  user.activated_at = now

  // Mark the activation code as redeemed.
  activation.used_at = now

  write(USERS_KEY, users)
  write(ACTIVATION_KEY, records)

  // Create an authenticated employee session.
  write(SESSION_KEY, {
    user_id: user.user_id,
    issued_at: now,
  })

  return user
}
// ---- Settings ----

export function getSettings() {
  return read(SETTINGS_KEY, DEFAULT_SETTINGS)
}

export function saveSettings(s) {
  write(SETTINGS_KEY, s)
}

// ---- Derived: department day summary (Pending is system-derived) ----

export function getDaySummary(date, department) {
  const users = getUsers(department).filter((u) => u.active !== false)
  const records = getAttendanceByDate(date, department)
  const members = users.map((u) => {
    const r = records.find((x) => x.user_id === u.user_id)
    return { ...u, ...r, status: r ? r.status : 'Pending' }
  })
  const totals = ALL_STATUSES.concat('Pending').map((s) => ({
    status: s,
    count: members.filter((m) => m.status === s).length,
  }))
  const responded = members.filter((m) => m.status !== 'Pending')
  return {
    date,
    members,
    totals,
    responded,
    pending: members.filter((m) => m.status === 'Pending'),
    responseRate: members.length ? Math.round((responded.length / members.length) * 100) : 0,
  }
}

// ---- Exports ----

function csvEscape(v) {
  const s = String(v ?? '')
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
}

export function toCSV(rows) {
  const header = ['Name', 'Email', 'Department', 'Date', 'Status', 'Detail', 'Submitted At']
  const lines = rows.map((r) =>
    [r.name, r.email, r.department, r.date, r.status, detailText(r), r.submitted_at]
      .map(csvEscape)
      .join(',')
  )
  return [header.join(','), ...lines].join('\n')
}

export function detailText(r) {
  if (r.status === 'Mix') return (r.modes || []).join(' + ')
  if (r.status === 'On Leave') return r.leave_type || ''
  return ''
}

export function whatsappSummary(date, department) {
  const s = getDaySummary(date, department)
  const lines = [`*Hadir — ${s.date}*`]
  s.responded.forEach((m) =>
    lines.push(`✅ ${m.name} — ${m.status}${detailText(m) ? ` (${detailText(m)})` : ''}`)
  )
  s.pending.forEach((m) => lines.push(`⏳ ${m.name} — pending`))
  return lines.join('\n')
}
