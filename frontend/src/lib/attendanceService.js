
import { supabase } from './supabase'

const WORK_MODES = ['WIO', 'WOO', 'WFH']
const MIX_MODES = ['WIO', 'WOO', 'WFH', 'AL', 'EL', 'HL']

export function malaysiaToday() {
  return new Date(Date.now() + 8 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10)
}

export function isValidMix(modes) {
  return (
    Array.isArray(modes) &&
    modes.length === 2 &&
    modes[0] !== modes[1] &&
    modes.every((mode) => MIX_MODES.includes(mode)) &&
    modes.some((mode) => WORK_MODES.includes(mode))
  )
}

function checkError(error) {
  if (!error) return

  if (error.code === '42501') {
    throw new Error(
      'Your account is not eligible. Please sign in again or contact your administrator.'
    )
  }

  if (error.code === '23514') {
    throw new Error(
      'Please check your attendance status and leave details.'
    )
  }

  throw new Error('Unable to confirm attendance. Please retry.')
}

export async function getTodayRecord(date = malaysiaToday()) {
  const { data, error } = await supabase.rpc('personal_attendance', {
    from_date: date,
    to_date: date,
  })

  checkError(error)

  return data?.[0] ?? null
}

export async function submitAttendance({
  status,
  mix_status = [],
  leave_type = '',
}) {
  if (status === 'Mix' && !isValidMix(mix_status)) {
    throw new Error(
      'Select different AM and PM statuses, including at least one work arrangement.'
    )
  }

  const { data, error } = await supabase.rpc('submit_attendance', {
    p_status: status,
    p_mix_status: status === 'Mix' ? [...mix_status] : [],
    p_leave_type: status === 'On Leave' ? leave_type.trim() : null,
  })

  checkError(error)

  if (!data?.[0]) {
    throw new Error('Unable to confirm attendance. Please retry.')
  }

  return data[0]
}
