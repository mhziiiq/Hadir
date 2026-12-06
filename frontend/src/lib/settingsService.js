
import { supabase } from './supabase'

const SETTINGS_FIELDS = [
  'department_id',
  'working_days',
  'reminder_time',
  'followup_time',
  'summary_time',
  'reminders_enabled',
  'updated_at',
].join(',')

export const WORKING_DAYS = [
  { label: 'Mon', value: 1 },
  { label: 'Tue', value: 2 },
  { label: 'Wed', value: 3 },
  { label: 'Thu', value: 4 },
  { label: 'Fri', value: 5 },
  { label: 'Sat', value: 6 },
  { label: 'Sun', value: 7 },
]

function checkError(error) {
  if (!error) return

  switch (error.code) {
    case '42501':
      throw new Error(
        'You are not authorised to manage department settings.'
      )

    case '22023':
      throw new Error(
        'Invalid working days or reminder schedule.'
      )

    case 'P0002':
      throw new Error(
        'Department settings could not be found.'
      )

    default:
      throw new Error(
        'Unable to complete the settings request. Please retry.'
      )
  }
}

function normaliseTime(value) {
  if (
    typeof value !== 'string' ||
    !/^([01]\d|2[0-3]):[0-5]\d(?::00(?:\.0+)?)?$/.test(value)
  ) {
    throw new Error('Invalid reminder time.')
  }

  return value.slice(0, 5)
}

export function validateSettings(settings) {
  if (!settings) {
    return 'Department settings are unavailable.'
  }

  const days = settings.working_days

  if (!Array.isArray(days) || days.length === 0) {
    return 'Select at least one working day.'
  }

  if (
    new Set(days).size !== days.length ||
    days.some(
      (day) =>
        !Number.isInteger(day) ||
        day < 1 ||
        day > 7
    )
  ) {
    return 'Invalid working days.'
  }

  const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/

  const times = [
    settings.reminder_time,
    settings.followup_time,
    settings.summary_time,
  ]

  if (
    times.some(
      (time) =>
        typeof time !== 'string' ||
        !timePattern.test(time)
    )
  ) {
    return 'Please complete all reminder times.'
  }

  if (
    settings.reminder_time >= settings.followup_time
  ) {
    return 'Follow-up reminder must be after the daily reminder.'
  }

  if (
    settings.followup_time >= settings.summary_time
  ) {
    return 'Admin summary must be after the follow-up reminder.'
  }

  if (
    typeof settings.reminders_enabled !== 'boolean'
  ) {
    return 'Invalid reminder preference.'
  }

  return ''
}

function normaliseSettings(row, departmentId) {
  if (!row || row.department_id !== departmentId) {
    throw new Error(
      'Unable to verify department settings.'
    )
  }

  const settings = {
    department_id: row.department_id,

    working_days: Array.isArray(row.working_days)
      ? [...row.working_days].sort((a, b) => a - b)
      : [],

    reminder_time: normaliseTime(
      row.reminder_time
    ),

    followup_time: normaliseTime(
      row.followup_time
    ),

    summary_time: normaliseTime(
      row.summary_time
    ),

    reminders_enabled: row.reminders_enabled,

    updated_at: row.updated_at || null,
  }

  const validationError = validateSettings(settings)

  if (validationError) {
    throw new Error(validationError)
  }

  return settings
}

export async function getSettings(departmentId) {
  if (!departmentId) {
    throw new Error(
      'Department could not be identified.'
    )
  }

  const { data, error } = await supabase
    .from('settings')
    .select(SETTINGS_FIELDS)
    .eq('department_id', departmentId)
    .maybeSingle()

  checkError(error)

  if (!data) {
    throw new Error(
      'Department settings are unavailable. Please contact your administrator.'
    )
  }

  return normaliseSettings(data, departmentId)
}

export async function saveSettings(
  settings,
  departmentId
) {
  if (
    !departmentId ||
    settings?.department_id !== departmentId
  ) {
    throw new Error(
      'Department settings could not be verified.'
    )
  }

  const validationError = validateSettings(settings)

  if (validationError) {
    throw new Error(validationError)
  }

  const { data, error } = await supabase.rpc(
    'update_settings',
    {
      p_working_days: [
        ...settings.working_days,
      ].sort((a, b) => a - b),

      p_reminder_time: settings.reminder_time,

      p_followup_time: settings.followup_time,

      p_summary_time: settings.summary_time,

      p_reminders_enabled:
        settings.reminders_enabled,
    }
  )

  checkError(error)

  const saved = Array.isArray(data)
    ? data.length === 1
      ? data[0]
      : null
    : data

  if (!saved) {
    throw new Error(
      'Unable to confirm saved settings. Reload settings before retrying.'
    )
  }

  return normaliseSettings(saved, departmentId)
}
