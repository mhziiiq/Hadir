
import { supabase } from './supabase'

const WORK_MODES = ['WIO', 'WOO', 'WFH']

const MIX_MODES = [
  ...WORK_MODES,
  'AL',
  'EL',
  'HL',
]

export function malaysiaToday() {
  return new Date(
    Date.now() + 8 * 60 * 60 * 1000
  )
    .toISOString()
    .slice(0, 10)
}

// Exactly one AM and one PM selection.

export function isValidMix(modes) {
  return (
    Array.isArray(modes) &&
    modes.length === 2 &&
    new Set(modes).size === 2 &&
    modes.every((mode) =>
      MIX_MODES.includes(mode)
    ) &&
    modes.some((mode) =>
      WORK_MODES.includes(mode)
    )
  )
}

// Only explicitly marked records have AM/PM semantics.

export function isVerifiedMix(record) {
  return (
    record?.status === 'Mix' &&
    record.mix_is_am_pm === true &&
    isValidMix(record.mix_status)
  )
}

// Return verified AM/PM selections.
// Never infer periods from legacy arrays.

export function getMixPeriods(record) {
  if (!isVerifiedMix(record)) {
    return null
  }

  return {
    am: record.mix_status[0],
    pm: record.mix_status[1],
  }
}

export function getMixDescription(record) {
  if (record?.status !== 'Mix') {
    return ''
  }

  const periods = getMixPeriods(record)

  if (periods) {
    return `AM: ${periods.am} · PM: ${periods.pm}`
  }

  return Array.isArray(record.mix_status) &&
    record.mix_status.length > 0
    ? record.mix_status.join(' + ')
    : 'Mixed arrangement'
}

function checkError(error) {
  if (!error) return

  if (error.code === '42501') {
    throw new Error(
      'Your account is not eligible to access attendance. Please sign in again or contact your administrator.'
    )
  }

  if (error.code === '23514') {
    throw new Error(
      'Please check your attendance status and leave selections.'
    )
  }

  throw new Error(
    'Unable to complete the attendance request. Please try again.'
  )
}

function normaliseRecord(record) {
  if (!record) return null

  return {
    ...record,

    mix_status: Array.isArray(record.mix_status)
      ? [...record.mix_status]
      : [],

    mix_is_am_pm:
      record.status === 'Mix' &&
      record.mix_is_am_pm === true &&
      isValidMix(record.mix_status),
  }
}

// Retrieve the caller's own attendance record.
// Includes the persisted AM/PM marker from migration 0023.

export async function getTodayRecord(
  date = malaysiaToday()
) {
  const { data, error } = await supabase.rpc(
    'personal_attendance',
    {
      from_date: date,
      to_date: date,
    }
  )

  checkError(error)

  if (!Array.isArray(data)) {
    throw new Error(
      'Invalid attendance response. Please refresh.'
    )
  }

  return normaliseRecord(data[0] ?? null)
}

// Submit or edit today's attendance.
// The backend determines identity, department and MYT date.

export async function submitAttendance({
  status,
  mix_status = [],
  leave_type = '',
}) {
  if (
    status === 'Mix' &&
    !isValidMix(mix_status)
  ) {
    throw new Error(
      'Select different AM and PM statuses, including at least one work mode.'
    )
  }

  const { data, error } = await supabase.rpc(
    'submit_attendance',
    {
      p_status: status,

      p_mix_status:
        status === 'Mix'
          ? [...mix_status]
          : [],

      p_leave_type:
        status === 'On Leave'
          ? leave_type.trim()
          : null,
    }
  )

  checkError(error)

  const saved = data?.[0]

  if (!saved) {
    throw new Error(
      'Attendance confirmation was unavailable. Refresh before submitting again.'
    )
  }

  // The mutation response does not contain mix_is_am_pm.
  // Read the persisted record to confirm its AM/PM semantics.

  try {
    const confirmed = await getTodayRecord(
      saved.date
    )

    if (confirmed) {
      return confirmed
    }
  } catch {
    // The write succeeded, but confirmation failed.
    // Do not report a successful write as a failed submission.
  }

  // Preserve the saved response without inventing an AM/PM marker.
  // A later successful refresh can restore the verified periods.

  return normaliseRecord({
    ...saved,
    mix_is_am_pm: false,
  })
}
