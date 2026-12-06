
import { supabase } from './supabase'
import {
    malaysiaToday,
    isVerifiedMix,
    getMixDescription,
} from './attendanceService'

export const PERSONAL_STATUSES = [
    'WIO',
    'WOO',
    'WFH',
    'Mix',
    'On Leave',
    'MC',
]

export const DEPARTMENT_STATUSES = [
    'WIO',
    'WOO',
    'WFH',
    'Mix',
    'On Leave',
]

export const COLORS = {
    WIO: '#0D9488',
    WOO: '#6366F1',
    WFH: '#3B82F6',
    Mix: '#8B5CF6',
    'On Leave': '#F59E0B',
    MC: '#EF4444',
}

const GRANULARITIES = [
    'daily',
    'weekly',
    'monthly',
]

const STATUS_LABELS = {
    WIO: 'Working in Office',
    WOO: 'Working Out of Office',
    WFH: 'Working from Home',
    Mix: 'Mixed arrangement',
    'On Leave': 'On Leave',
    MC: 'Medical Leave',
}

// Date utilities

function toISO(date) {
    return date.toISOString().slice(0, 10)
}

function isValidDate(value) {
    if (
        typeof value !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(value)
    ) {
        return false
    }

    const date = new Date(`${value}T00:00:00Z`)

    return (
        !Number.isNaN(date.getTime()) &&
        toISO(date) === value
    )
}

export function shiftDate(date, days) {
    if (!isValidDate(date)) {
        throw new Error('Invalid date.')
    }

    const result = new Date(`${date}T00:00:00Z`)

    result.setUTCDate(result.getUTCDate() + days)

    return toISO(result)
}

export function formatDate(date) {
    return new Date(
        `${date}T12:00:00Z`
    ).toLocaleDateString('en-MY', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'Asia/Kuala_Lumpur',
    })
}

export function getRange(
    date,
    period,
    today = malaysiaToday()
) {
    if (
        !isValidDate(date) ||
        !isValidDate(today) ||
        !GRANULARITIES.includes(period)
    ) {
        throw new Error('Invalid history period.')
    }

    const selectedDate = date > today ? today : date

    const selected = new Date(
        `${selectedDate}T00:00:00Z`
    )

    const start = new Date(selected)
    const end = new Date(selected)

    if (period === 'weekly') {
        const offset = (selected.getUTCDay() + 6) % 7

        start.setUTCDate(start.getUTCDate() - offset)

        end.setTime(start.getTime())
        end.setUTCDate(end.getUTCDate() + 6)
    }

    if (period === 'monthly') {
        start.setUTCDate(1)
        end.setUTCMonth(end.getUTCMonth() + 1, 0)
    }

    return {
        from: toISO(start),
        to: toISO(end) > today
            ? today
            : toISO(end),
    }
}

function validateRange(from, to) {
    if (!isValidDate(from) || !isValidDate(to)) {
        throw new Error('Please select valid dates.')
    }

    if (from > to) {
        throw new Error(
            'The start date cannot be after the end date.'
        )
    }

    if (to > malaysiaToday()) {
        throw new Error(
            'Future attendance dates are not available.'
        )
    }
}

function checkError(error) {
    if (!error) return

    if (error.code === '42501') {
        throw new Error(
            'You are not authorised to view attendance history.'
        )
    }

    throw new Error(
        'Unable to load attendance history. Please try again.'
    )
}

function readCount(value) {
    const count = Number(value)

    if (
        value === null ||
        value === undefined ||
        !Number.isSafeInteger(count) ||
        count < 0
    ) {
        throw new Error(
            'Invalid attendance statistics received.'
        )
    }

    return count
}

// Personal history

export async function getPersonalHistory(from, to) {
    validateRange(from, to)

    const { data, error } = await supabase.rpc(
        'personal_attendance',
        {
            from_date: from,
            to_date: to,
        }
    )

    checkError(error)

    if (!Array.isArray(data)) {
        throw new Error(
            'Invalid personal history response.'
        )
    }

    return data.map((record) => {
        if (
            !PERSONAL_STATUSES.includes(record.status) ||
            !isValidDate(record.date) ||
            record.date < from ||
            record.date > to
        ) {
            throw new Error(
                'Invalid personal attendance record.'
            )
        }

        return {
            attendance_id: record.attendance_id,
            date: record.date,
            status: record.status,
            mix_status: Array.isArray(record.mix_status)
                ? [...record.mix_status]
                : [],
            mix_is_am_pm: isVerifiedMix(record),
            leave_type: record.leave_type || null,
            submitted_at: record.submitted_at,
            updated_at: record.updated_at,
        }
    }).sort((a, b) =>
        b.date.localeCompare(a.date)
    )
}

export function getPersonalDescription(record) {
    if (record.status === 'Mix') {
        return getMixDescription(record)
    }

    if (record.status === 'On Leave') {
        return record.leave_type || 'On Leave'
    }

    return STATUS_LABELS[record.status]
        || record.status
}

export function isPersonalMixVerified(record) {
    return isVerifiedMix(record)
}

// Department history

export async function getDepartmentHistory(
    from,
    to,
    granularity = 'daily'
) {
    validateRange(from, to)

    if (!GRANULARITIES.includes(granularity)) {
        throw new Error('Invalid history granularity.')
    }

    const { data, error } = await supabase.rpc(
        'department_attendance_history',
        {
            from_date: from,
            to_date: to,
            granularity,
        }
    )

    checkError(error)

    if (!Array.isArray(data)) {
        throw new Error(
            'Invalid department history response.'
        )
    }

    return data.map((row) => {
        if (!isValidDate(row.bucket)) {
            throw new Error(
                'Invalid attendance history date.'
            )
        }

        const result = {
            bucket: row.bucket,
            records: readCount(row.records),
            WIO: readCount(row.wio),
            WOO: readCount(row.woo),
            WFH: readCount(row.wfh),
            Mix: readCount(row.mix),
            'On Leave': readCount(row.on_leave),
        }

        const total = DEPARTMENT_STATUSES.reduce(
            (sum, status) => sum + result[status],
            0
        )

        if (total !== result.records) {
            throw new Error(
                'Department attendance totals are inconsistent.'
            )
        }

        return result
    }).sort((a, b) =>
        a.bucket.localeCompare(b.bucket)
    )
}

// Department analytics

export function summariseDepartmentHistory(rows) {
    const counts = Object.fromEntries(
        DEPARTMENT_STATUSES.map(
            (status) => [status, 0]
        )
    )

    let total = 0

    for (const row of rows) {
        total += row.records

        for (const status of DEPARTMENT_STATUSES) {
            counts[status] += row[status]
        }
    }

    const breakdown = DEPARTMENT_STATUSES.map(
        (status) => ({
            name: status,
            value: counts[status],
            color: COLORS[status],
        })
    )

    return {
        total,
        counts,
        breakdown,
    }
}

export function buildTrend(rows, from, to, period) {
    validateRange(from, to)

    if (!GRANULARITIES.includes(period)) {
        throw new Error('Invalid trend period.')
    }

    const groups = new Map()

    function getKey(date) {
        if (period === 'monthly') {
            return `W${Math.ceil(
                Number(date.slice(8, 10)) / 7
            )}`
        }

        return date
    }

    let current = from

    while (current <= to) {
        const key = getKey(current)

        if (!groups.has(key)) {
            groups.set(key, {
                label: period === 'monthly'
                    ? key
                    : new Date(
                        `${current}T12:00:00Z`
                    ).toLocaleDateString('en-MY', {
                        weekday: 'short',
                        timeZone: 'Asia/Kuala_Lumpur',
                    }),
                WIO: 0,
                WOO: 0,
                WFH: 0,
                Mix: 0,
                'On Leave': 0,
            })
        }

        current = shiftDate(current, 1)
    }

    for (const row of rows) {
        if (row.bucket < from || row.bucket > to) {
            continue
        }

        const group = groups.get(
            getKey(row.bucket)
        )

        if (!group) continue

        for (const status of DEPARTMENT_STATUSES) {
            group[status] += row[status]
        }
    }

    return [...groups.values()]
}
