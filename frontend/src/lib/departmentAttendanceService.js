
import { supabase } from './supabase'

const WORK_MODES = ['WIO', 'WOO', 'WFH']

export const SHARED_STATUSES = [
  'WIO',
  'WOO',
  'WFH',
  'Mix',
  'On Leave',
  'Pending',
]

function checkError(error) {
  if (!error) return

  if (error.code === '42501') {
    throw new Error(
      'You are not authorised to view department attendance.'
    )
  }

  throw new Error(
    'Unable to load department attendance. Please retry.'
  )
}

function normaliseMember(row) {
  const status =
    row.status === 'MC' ? 'On Leave' : row.status

  if (!SHARED_STATUSES.includes(status)) {
    throw new Error(
      'An unexpected attendance status was received.'
    )
  }

  const workModes =
    status === 'Mix' && Array.isArray(row.work_modes)
      ? [...new Set(
          row.work_modes.filter(
            (mode) => WORK_MODES.includes(mode)
          )
        )]
      : []

  const maskedLeaveComponents =
    status === 'Mix'
      ? Math.max(
          0,
          Number(row.masked_leave_components) || 0
        )
      : 0

  return {
    user_id: row.user_id,
    name: row.name,
    status,
    responded: row.responded === true,
    work_modes: workModes,
    masked_leave_components: maskedLeaveComponents,
  }
}

export async function getDepartmentAttendance() {
  const { data, error } = await supabase.rpc(
    'department_attendance'
  )

  checkError(error)

  if (!Array.isArray(data)) {
    throw new Error(
      'Unable to verify department attendance.'
    )
  }

  return data.map(normaliseMember)
}

export async function getDepartmentAttendanceSummary() {
  const { data, error } = await supabase.rpc(
    'department_attendance_summary'
  )

  checkError(error)

  const summary = data?.[0]

  if (!summary) {
    throw new Error(
      'Unable to verify department statistics.'
    )
  }

  return {
    total: Number(summary.total),
    responded: Number(summary.responded),
    pending: Number(summary.pending),
    responseRate:
      summary.response_rate == null
        ? null
        : Number(summary.response_rate),
  }
}

export async function getDaySummary() {
  const members = await getDepartmentAttendance()

  const responded = members.filter(
    (member) => member.responded
  )

  const pending = members.filter(
    (member) => !member.responded
  )

  const total = members.length

  const totals = SHARED_STATUSES.map((status) => ({
    status,
    count: members.filter(
      (member) => member.status === status
    ).length,
  }))

  const responseRate =
    total > 0
      ? Number(
          ((responded.length / total) * 100).toFixed(1)
        )
      : null

  return {
    members,
    total,
    responded,
    pending,
    totals,
    responseRate,
  }
}

export function getSharedDescription(member) {
  switch (member.status) {
    case 'WIO':
      return 'Working in Office'

    case 'WOO':
      return 'Working Out of Office'

    case 'WFH':
      return 'Working from Home'

    case 'Mix': {
      const modes = [...(member.work_modes || [])]

      if (member.masked_leave_components > 0) {
        modes.push('On Leave')
      }

      return modes.join(' + ') || 'Mixed arrangement'
    }

    case 'On Leave':
      return 'On Leave'

    case 'Pending':
      return 'Not submitted yet'

    default:
      return 'Status unavailable'
  }
}
