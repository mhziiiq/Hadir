
import { useState } from 'react'
import { CalendarDays, Search, History as HistoryIcon } from 'lucide-react'
import {
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts'

import { useAuth } from '../lib/auth'
import * as api from '../lib/api'
import AppHeader from '../components/AppHeader'

const COLORS = {
  WIO: '#0D9488',
  WOO: '#6366F1',
  WFH: '#3B82F6',
  Mix: '#8B5CF6',
  'On Leave': '#F59E0B',
  MC: '#EF4444',
}

const STATUSES = [
  'WIO',
  'WOO',
  'WFH',
  'Mix',
  'On Leave',
]

// Date helpers
function toISO(date) {
  return date.toISOString().slice(0, 10)
}

function formatDate(date) {
  return new Date(`${date}T12:00:00Z`)
    .toLocaleDateString('en-MY', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Kuala_Lumpur',
    })
}

function getRange(date, period) {
  const selected = new Date(`${date}T00:00:00Z`)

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
    to: toISO(end),
  }
}

function visibleStatus(record, personal = false) {
  return !personal && record.status === 'MC'
    ? 'On Leave'
    : record.status
}

function getDescription(record, personal) {
  if (record.status === 'Mix') {
    const modes = (record.modes || []).map((mode) =>
      personal || ['WIO', 'WOO', 'WFH'].includes(mode)
        ? mode
        : 'Leave'
    )

    return [...new Set(modes)].join(' + ')
      || 'Mixed arrangement'
  }

  if (record.status === 'On Leave') {
    return personal
      ? record.leave_type || 'On Leave'
      : 'Unavailable'
  }

  if (record.status === 'MC') {
    return personal ? 'Medical Leave' : 'Unavailable'
  }

  return api.STATUS_LABELS[record.status]
    || record.status
}

function buildTrend(records, from, to, period) {
  const groups = {}

  const current = new Date(`${from}T00:00:00Z`)
  const end = new Date(`${to}T00:00:00Z`)

  function getKey(date) {
    if (period === 'monthly') {
      return `W${Math.ceil(
        Number(date.slice(8, 10)) / 7
      )}`
    }

    return date
  }

  while (current <= end) {
    const date = toISO(current)
    const key = getKey(date)

    if (!groups[key]) {
      groups[key] = {
        label: period === 'monthly'
          ? key
          : current.toLocaleDateString('en-MY', {
              weekday: 'short',
              timeZone: 'UTC',
            }),
        WIO: 0,
        WOO: 0,
        WFH: 0,
        Mix: 0,
        'On Leave': 0,
      }
    }

    current.setUTCDate(current.getUTCDate() + 1)
  }

  records.forEach((record) => {
    const key = getKey(record.date)
    const status = visibleStatus(record)

    if (groups[key] && STATUSES.includes(status)) {
      groups[key][status] += 1
    }
  })

  return Object.values(groups)
}

function StatusBadge({ status }) {
  const color = COLORS[status] || '#64748B'

  return (
    <span
      className="shrink-0 rounded-lg px-2.5
        py-1.5 text-xs font-semibold"
      style={{
        color,
        backgroundColor: `${color}18`,
      }}
    >
      {status}
    </span>
  )
}

function StatCard({ label, value }) {
  return (
    <div className="bg-white rounded-xl
      p-4 shadow-sm">

      <p className="text-xs text-slate-500">
        {label}
      </p>

      <p className="text-2xl font-bold
        text-teal-700 mt-1">
        {value}
      </p>
    </div>
  )
}

export default function History() {
  const { user, department } = useAuth()

  const today = api.malaysiaToday()

  const [tab, setTab] = useState('personal')
  const [period, setPeriod] = useState('daily')
  const [date, setDate] = useState(today)
  const [view, setView] = useState('overview')
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('All')

  const personal = tab === 'personal'

  const range = getRange(date, period)

  const from = range.from
  const to = range.to > today
    ? today
    : range.to

  const members = api.getUsers(department)

  const personalRecords = api.getAttendanceForUser(
    user.user_id,
    null,
    today
  )

  const departmentRecords = api
    .getAttendanceRange(from, to, department)
    .map((record) => ({
      ...record,
      name: members.find(
        (member) => member.user_id === record.user_id
      )?.name || 'Unknown member',
    }))

  // Department analytics
  const total = departmentRecords.length

  const breakdown = STATUSES.map((status) => ({
    name: status,
    value: departmentRecords.filter(
      (record) => visibleStatus(record) === status
    ).length,
    color: COLORS[status],
  }))

  const leaveCount = breakdown.find(
    (item) => item.name === 'On Leave'
  )?.value || 0

  const officeCount = breakdown.find(
    (item) => item.name === 'WIO'
  )?.value || 0

  const officeRate = total
    ? Math.round((officeCount / total) * 100)
    : 0

  const trend = buildTrend(
    departmentRecords,
    from,
    to,
    period
  )

  const filters = personal
    ? ['All', ...api.ALL_STATUSES]
    : ['All', ...STATUSES]

  const rows = (
    personal ? personalRecords : departmentRecords
  ).filter((record) => {
    const status = visibleStatus(record, personal)

    const matchesStatus =
      filter === 'All' || status === filter

    const matchesSearch =
      personal ||
      record.name.toLowerCase().includes(
        search.trim().toLowerCase()
      )

    return matchesStatus && matchesSearch
  })

  function changeTab(nextTab) {
    setTab(nextTab)
    setFilter('All')
    setSearch('')
  }

  return (
    <div className="min-h-dvh bg-slate-100 pb-8">

      <AppHeader
        title="Attendance history"
        subtitle={`Attendance records · ${department}`}
      />

      <div className="max-w-md mx-auto px-4
        pt-4 space-y-4">

        {/* Main tabs */}
        <div className="flex bg-slate-200
          rounded-xl p-1 gap-1">

          {[
            ['personal', 'My history'],
            ['department', 'Department'],
          ].map(([value, label]) => (
            <button
              key={value}
              onClick={() => changeTab(value)}
              className={`flex-1 rounded-lg py-3
                text-sm font-semibold ${
                  tab === value
                    ? 'bg-white text-teal-700 shadow-sm'
                    : 'text-slate-500'
                }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Personal history summary */}
        {personal && (
          <StatCard
            label="Total personal submissions"
            value={personalRecords.length}
          />
        )}

        {/* Department period selection */}
        {!personal && (
          <>
            <div className="flex bg-slate-200
              rounded-xl p-1 gap-1">

              {['daily', 'weekly', 'monthly'].map(
                (value) => (
                  <button
                    key={value}
                    onClick={() => setPeriod(value)}
                    className={`flex-1 py-2.5 rounded-lg
                      text-xs font-semibold capitalize ${
                        period === value
                          ? 'bg-white text-teal-700 shadow-sm'
                          : 'text-slate-500'
                      }`}
                  >
                    {value}
                  </button>
                )
              )}
            </div>

            <div className="bg-white rounded-xl
              p-4 shadow-sm">

              <label
                htmlFor="history-date"
                className="text-xs font-medium
                  text-slate-500"
              >
                {period === 'daily'
                  ? 'Select date'
                  : period === 'weekly'
                    ? 'Select a date within the week'
                    : 'Select a date within the month'}
              </label>

              <input
                id="history-date"
                type="date"
                value={date}
                max={today}
                onChange={(e) =>
                  setDate(e.target.value || today)
                }
                className="w-full mt-2 rounded-xl
                  border border-slate-200
                  px-3 py-3 text-sm"
              />

              <p className="text-xs text-slate-500 mt-3">
                {formatDate(from)}
                {from !== to && ` – ${formatDate(to)}`}
              </p>
            </div>

            {/* Overview / records switch */}
            <div className="flex bg-slate-200
              rounded-xl p-1 gap-1">

              {[
                ['overview', 'Overview'],
                ['records', 'Individual records'],
              ].map(([value, label]) => (
                <button
                  key={value}
                  onClick={() => setView(value)}
                  className={`flex-1 py-3 rounded-lg
                    text-xs font-semibold ${
                      view === value
                        ? 'bg-white text-teal-700 shadow-sm'
                        : 'text-slate-500'
                    }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </>
        )}

        {/* Department analytics overview */}
        {!personal && view === 'overview' && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <StatCard
                label="Total submissions"
                value={total}
              />

              <StatCard
                label="Work arrangements"
                value={total - leaveCount}
              />

              <StatCard
                label="On Leave"
                value={leaveCount}
              />

              <StatCard
                label="WIO share"
                value={total ? `${officeRate}%` : '—'}
              />
            </div>

            {/* Donut chart */}
            <div className="bg-white rounded-2xl
              p-4 shadow-sm">

              <h2 className="font-semibold
                text-slate-800">
                Attendance breakdown
              </h2>

              {total > 0 ? (
                <>
                  <div className="relative h-52 mt-2">

                    <ResponsiveContainer
                      width="100%"
                      height="100%"
                    >
                      <PieChart>
                        <Pie
                          data={breakdown.filter(
                            (item) => item.value > 0
                          )}
                          dataKey="value"
                          nameKey="name"
                          innerRadius={62}
                          outerRadius={87}
                          paddingAngle={2}
                          stroke="none"
                        >
                          {breakdown
                            .filter((item) => item.value > 0)
                            .map((item) => (
                              <Cell
                                key={item.name}
                                fill={item.color}
                              />
                            ))}
                        </Pie>

                        <Tooltip />
                      </PieChart>
                    </ResponsiveContainer>

                    <div className="absolute inset-0
                      flex flex-col items-center
                      justify-center pointer-events-none">

                      <p className="text-3xl font-bold
                        text-slate-800">
                        {total}
                      </p>

                      <p className="text-xs text-slate-500">
                        Submissions
                      </p>
                    </div>
                  </div>

                  <div className="space-y-3 mt-2">
                    {breakdown.map((item) => (
                      <div
                        key={item.name}
                        className="flex items-center gap-2"
                      >
                        <span
                          className="w-3 h-3 rounded-full"
                          style={{
                            backgroundColor: item.color,
                          }}
                        />

                        <span className="text-sm
                          text-slate-600 flex-1">
                          {item.name}
                        </span>

                        <span className="text-sm
                          font-semibold text-slate-800">
                          {item.value}
                        </span>

                        <span className="text-xs
                          text-slate-400 w-12 text-right">
                          {Math.round(
                            item.value / total * 100
                          )}%
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <div className="py-10 text-center
                  text-sm text-slate-400">
                  No attendance submissions
                  for this period.
                </div>
              )}
            </div>

            {/* Daily status comparison */}
            {period === 'daily' && total > 0 && (
              <div className="bg-white rounded-2xl
                p-4 shadow-sm space-y-4">

                <h2 className="font-semibold
                  text-slate-800">
                  Attendance by status
                </h2>

                {breakdown.map((item) => (
                  <div key={item.name}>
                    <div className="flex justify-between
                      text-xs mb-2">

                      <span className="text-slate-600">
                        {item.name}
                      </span>

                      <span className="font-semibold">
                        {item.value}
                      </span>
                    </div>

                    <div className="h-3 bg-slate-100
                      rounded-full overflow-hidden">

                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${item.value / total * 100}%`,
                          backgroundColor: item.color,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Weekly / monthly trend */}
            {period !== 'daily' && total > 0 && (
              <div className="bg-white rounded-2xl
                p-4 shadow-sm">

                <h2 className="font-semibold
                  text-slate-800">
                  Attendance trends
                </h2>

                <p className="text-xs text-slate-500 mt-1">
                  {period === 'weekly'
                    ? 'Submissions by day'
                    : 'Submissions by week of the month'}
                </p>

                <div className="h-64 mt-4">
                  <ResponsiveContainer
                    width="100%"
                    height="100%"
                  >
                    <BarChart data={trend}>
                      <CartesianGrid
                        strokeDasharray="3 3"
                        vertical={false}
                        stroke="#E2E8F0"
                      />

                      <XAxis
                        dataKey="label"
                        tick={{ fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                      />

                      <YAxis
                        allowDecimals={false}
                        tick={{ fontSize: 11 }}
                        width={28}
                        axisLine={false}
                        tickLine={false}
                      />

                      <Tooltip />

                      {STATUSES.map((status) => (
                        <Bar
                          key={status}
                          dataKey={status}
                          stackId="attendance"
                          fill={COLORS[status]}
                        />
                      ))}
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                <div className="flex flex-wrap
                  justify-center gap-3 mt-3">

                  {STATUSES.map((status) => (
                    <div
                      key={status}
                      className="flex items-center gap-1"
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{
                          backgroundColor: COLORS[status],
                        }}
                      />

                      <span className="text-xs
                        text-slate-500">
                        {status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <button
              onClick={() => setView('records')}
              className="w-full bg-white border
                border-teal-200 rounded-xl py-3
                text-sm font-semibold text-teal-700"
            >
              View individual records
            </button>

            <p className="text-center text-xs
              text-slate-400">
              Statistics are based on submitted records.
            </p>
          </>
        )}

        {/* Individual records */}
        {(personal || view === 'records') && (
          <>
            <div className="bg-white rounded-xl
              p-4 shadow-sm space-y-3">

              {!personal && (
                <div className="relative">
                  <Search
                    size={18}
                    className="absolute left-3 top-1/2
                      -translate-y-1/2 text-slate-400"
                  />

                  <input
                    type="search"
                    placeholder="Search team members..."
                    value={search}
                    onChange={(e) =>
                      setSearch(e.target.value)
                    }
                    className="w-full rounded-xl border
                      border-slate-200 pl-10 pr-3
                      py-3 text-sm"
                  />
                </div>
              )}

              <select
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                className="w-full rounded-xl border
                  border-slate-200 px-3 py-3 text-sm"
              >
                {filters.map((status) => (
                  <option key={status} value={status}>
                    {status === 'All'
                      ? 'All statuses'
                      : status}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center
              justify-between">

              <h2 className="font-semibold
                text-slate-800">
                Attendance records
              </h2>

              <span className="text-xs text-slate-500">
                {rows.length} records
              </span>
            </div>

            <div className="space-y-2">
              {rows.map((record) => (
                <div
                  key={record.attendance_id}
                  className="bg-white rounded-xl
                    p-3 shadow-sm flex
                    items-center gap-3"
                >
                  <div className="w-10 h-10 shrink-0
                    rounded-full bg-teal-50
                    text-teal-700 flex items-center
                    justify-center">

                    {personal ? (
                      <CalendarDays size={20} />
                    ) : (
                      <span className="text-sm font-semibold">
                        {record.name
                          .split(/\s+/)
                          .slice(0, 2)
                          .map((word) => word[0])
                          .join('')}
                      </span>
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold
                      text-slate-800">

                      {personal
                        ? formatDate(record.date)
                        : record.name}

                      {!personal &&
                        record.user_id === user.user_id && (
                          <span className="ml-1 text-xs
                            font-normal text-teal-600">
                            (You)
                          </span>
                        )}
                    </p>

                    <p className="text-xs
                      text-slate-500 mt-1">
                      {getDescription(record, personal)}
                    </p>

                    {!personal && (
                      <p className="text-xs
                        text-slate-400 mt-1">
                        {formatDate(record.date)}
                      </p>
                    )}
                  </div>

                  <StatusBadge
                    status={visibleStatus(record, personal)}
                  />
                </div>
              ))}
            </div>

            {rows.length === 0 && (
              <div className="bg-white rounded-xl
                p-8 text-center shadow-sm">

                <HistoryIcon
                  size={32}
                  className="mx-auto text-slate-300 mb-3"
                />

                <p className="font-semibold
                  text-slate-700">
                  No attendance records
                </p>

                <p className="text-xs text-slate-500 mt-1">
                  Try another date or filter.
                </p>
              </div>
            )}

            <p className="text-center text-xs
              text-slate-400">
              Attendance history is read-only.
            </p>
          </>
        )}
      </div>
    </div>
  )
}
