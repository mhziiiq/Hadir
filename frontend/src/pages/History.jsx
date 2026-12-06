
import { useEffect, useState } from 'react'
import {
  CalendarDays,
  History as HistoryIcon,
  RefreshCw,
} from 'lucide-react'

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
import { malaysiaToday } from '../lib/attendanceService'
import * as api from '../lib/historyService'
import AppHeader from '../components/AppHeader'

const {
  COLORS,
  PERSONAL_STATUSES,
  DEPARTMENT_STATUSES,
} = api

const DATE_INPUT_CLASS =
  'w-full min-w-0 mt-2 rounded-xl border border-slate-200 px-3 py-3 text-sm bg-white'

function StatusBadge({ status }) {
  const color = COLORS[status] || '#64748B'

  return (
    <span
      className="shrink-0 rounded-lg px-2.5 py-1.5
        text-xs font-semibold"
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
    <div className="bg-white rounded-xl p-4 shadow-sm">

      <p className="text-xs text-slate-500">
        {label}
      </p>

      <p className="text-2xl font-bold text-teal-700 mt-1">
        {value}
      </p>

    </div>
  )
}

function TabSelector({ options, value, onChange }) {
  return (
    <div className="flex bg-slate-200 rounded-xl p-1 gap-1">

      {options.map(([key, label]) => (
        <button
          key={key}
          type="button"
          aria-pressed={value === key}
          onClick={() => onChange(key)}
          className={`flex-1 rounded-lg py-3
            text-sm font-semibold transition-colors ${value === key
              ? 'bg-white text-teal-700 shadow-sm'
              : 'text-slate-500'
            }`}
        >
          {label}
        </button>
      ))}

    </div>
  )
}

function EmptyState({
  title = 'No attendance records',
  description = 'Try another date or filter.',
}) {
  return (
    <div className="bg-white rounded-xl p-8
      text-center shadow-sm">

      <HistoryIcon
        size={32}
        className="mx-auto text-slate-300 mb-3"
      />

      <p className="font-semibold text-slate-700">
        {title}
      </p>

      <p className="text-xs text-slate-500 mt-1">
        {description}
      </p>

    </div>
  )
}

function LoadingState() {
  return (
    <div
      role="status"
      className="bg-white rounded-xl p-8
        text-center shadow-sm"
    >
      <RefreshCw
        size={24}
        className="mx-auto text-teal-600
          animate-spin mb-3"
      />

      <p className="text-sm text-slate-500">
        Loading attendance history...
      </p>
    </div>
  )
}

function ErrorState({ message, onRetry }) {
  return (
    <div className="bg-white rounded-xl p-5 shadow-sm">

      <p className="font-semibold text-slate-800">
        Unable to load history
      </p>

      <p
        role="alert"
        className="text-sm text-red-600 mt-2"
      >
        {message}
      </p>

      <button
        type="button"
        onClick={onRetry}
        className="mt-4 w-full rounded-xl bg-teal-600
          text-white py-3 text-sm font-semibold"
      >
        Retry
      </button>

    </div>
  )
}

// Personal history

function PersonalHistory({
  records,
  filter,
  setFilter,
}) {
  const filteredRecords = records.filter(
    (record) =>
      filter === 'All' ||
      record.status === filter
  )

  return (
    <>
      <StatCard
        label="Total personal submissions"
        value={records.length}
      />

      <div className="bg-white rounded-xl p-4 shadow-sm">

        <label
          htmlFor="personal-status-filter"
          className="text-xs font-medium text-slate-500"
        >
          Attendance status
        </label>

        <select
          id="personal-status-filter"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className={DATE_INPUT_CLASS}
        >
          {['All', ...PERSONAL_STATUSES].map(
            (status) => (
              <option key={status} value={status}>
                {status === 'All'
                  ? 'All statuses'
                  : status}
              </option>
            )
          )}
        </select>

      </div>

      <div className="flex items-center justify-between">

        <h2 className="font-semibold text-slate-800">
          Attendance records
        </h2>

        <span className="text-xs text-slate-500">
          {filteredRecords.length} records
        </span>

      </div>

      <div className="space-y-2">

        {filteredRecords.map((record) => (
          <div
            key={record.attendance_id}
            className="bg-white rounded-xl p-3
              shadow-sm flex items-center gap-3"
          >

            <div className="w-10 h-10 shrink-0
              rounded-full bg-teal-50 text-teal-700
              flex items-center justify-center">

              <CalendarDays size={20} />

            </div>

            <div className="flex-1 min-w-0">

              <p className="text-sm font-semibold
                text-slate-800">

                {api.formatDate(record.date)}

              </p>

              <p className="text-xs text-slate-500
                mt-1 break-words">

                {api.getPersonalDescription(record)}

              </p>


              {record.status === 'Mix' && (
                <p className="text-[11px]
    text-slate-400 mt-1">

                  {api.isPersonalMixVerified(record)
                    ? 'AM/PM arrangement'
                    : 'Saved combination'}

                </p>
              )}


            </div>

            <StatusBadge status={record.status} />

          </div>
        ))}

      </div>

      {filteredRecords.length === 0 && (
        <EmptyState
          title={
            records.length === 0
              ? 'No attendance records'
              : 'No matching records'
          }
          description="Try another date range or status."
        />
      )}

      <p className="text-center text-xs text-slate-400">
        Attendance history is read-only.
      </p>
    </>
  )
}

// Department analytics

function DepartmentHistory({
  records,
  from,
  to,
  period,
}) {
  const {
    total,
    counts,
    breakdown,
  } = api.summariseDepartmentHistory(records)

  const trend = api.buildTrend(
    records,
    from,
    to,
    period
  )

  const chartData = breakdown.filter(
    (item) => item.value > 0
  )

  return (
    <>
      <div className="grid grid-cols-2 gap-3">

        <StatCard
          label="Total submissions"
          value={total}
        />

        <StatCard
          label="WIO submissions"
          value={counts.WIO}
        />

        <StatCard
          label="WFH submissions"
          value={counts.WFH}
        />

        <StatCard
          label="On Leave"
          value={counts['On Leave']}
        />

      </div>

      {/* Attendance breakdown */}

      <div className="bg-white rounded-2xl p-4 shadow-sm">

        <h2 className="font-semibold text-slate-800">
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
                    data={chartData}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={60}
                    outerRadius={85}
                    paddingAngle={2}
                    stroke="none"
                    isAnimationActive={false}
                  >
                    {chartData.map((item) => (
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
                flex flex-col items-center justify-center
                pointer-events-none">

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
                    className="w-3 h-3 rounded-full shrink-0"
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

                  <span className="text-xs text-slate-400
                    w-12 text-right">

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

          <h2 className="font-semibold text-slate-800">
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

      {/* Weekly and monthly trends */}

      {period !== 'daily' && total > 0 && (
        <div className="bg-white rounded-2xl p-4 shadow-sm">

          <h2 className="font-semibold text-slate-800">
            Attendance trends
          </h2>

          <p className="text-xs text-slate-500 mt-1">
            {period === 'weekly'
              ? 'Submissions by day'
              : 'Submissions by seven-day group'}
          </p>

          <div className="h-64 mt-4">

            <ResponsiveContainer
              width="100%"
              height="100%"
            >
              <BarChart
                data={trend}
                margin={{
                  top: 5,
                  right: 5,
                  left: 0,
                  bottom: 0,
                }}
              >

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
                  width={35}
                  axisLine={false}
                  tickLine={false}
                />

                <Tooltip />

                {DEPARTMENT_STATUSES.map((status) => (
                  <Bar
                    key={status}
                    dataKey={status}
                    stackId="attendance"
                    fill={COLORS[status]}
                    isAnimationActive={false}
                  />
                ))}

              </BarChart>
            </ResponsiveContainer>

          </div>

          <div className="flex flex-wrap
            justify-center gap-3 mt-3">

            {DEPARTMENT_STATUSES.map((status) => (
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

                <span className="text-xs text-slate-500">
                  {status}
                </span>

              </div>
            ))}

          </div>

          {period === 'monthly' && (
            <p className="text-[11px] text-slate-400
              text-center mt-3">

              W1 = days 1-7, W2 = days 8-14,
              W3 = days 15-21, W4 = days 22-28,
              W5 = remaining days.

            </p>
          )}

        </div>
      )}

      {/* Calculation and privacy notes */}

      <div className="rounded-xl bg-slate-200/60
        p-4 space-y-2">

        <p className="text-xs font-semibold text-slate-600">
          About these statistics
        </p>

        <p className="text-xs text-slate-500 leading-relaxed">
          Totals represent submitted attendance records,
          not unique employees. Mix counts as one
          submission.
        </p>

        <p className="text-xs text-slate-500 leading-relaxed">
          Leave categories are grouped for privacy.
          Missing submissions are not counted as absences.
        </p>

      </div>
    </>
  )
}

// Account-scoped History page

export default function History() {
  const { user } = useAuth()

  return (
    <HistoryContent
      key={`${user.user_id}:${user.department_id}`}
    />
  )
}

function HistoryContent() {
  const { user, department } = useAuth()

  const [today, setToday] = useState(malaysiaToday)

  const [tab, setTab] = useState('personal')
  const [period, setPeriod] = useState('daily')
  const [date, setDate] = useState(malaysiaToday)

  const [personalFrom, setPersonalFrom] = useState(
    () => api.shiftDate(malaysiaToday(), -29)
  )

  const [personalTo, setPersonalTo] = useState(
    malaysiaToday
  )

  const [filter, setFilter] = useState('All')

  const [result, setResult] = useState(null)
  const [retry, setRetry] = useState(0)

  const personal = tab === 'personal'

  const departmentRange = api.getRange(
    date,
    period,
    today
  )

  const from = personal
    ? personalFrom
    : departmentRange.from

  const to = personal
    ? personalTo
    : departmentRange.to

  const validRange = Boolean(
    from &&
    to &&
    from <= to &&
    to <= today
  )

  const requestKey = [
    user.user_id,
    user.department_id,
    tab,
    from,
    to,
    retry,
  ].join(':')

  const currentResult =
    result?.key === requestKey
      ? result
      : null

  const records = currentResult?.records || []

  const error = currentResult?.error || ''

  const loading = validRange && !currentResult

  // Keep Malaysian calendar date current.

  useEffect(() => {
    function checkDate() {
      const nextToday = malaysiaToday()

      if (nextToday !== today) {
        setToday(nextToday)

        setDate((previous) =>
          previous === today
            ? nextToday
            : previous
        )

        setPersonalTo((previous) =>
          previous === today
            ? nextToday
            : previous
        )
      }
    }

    const timer = setInterval(checkDate, 1000)

    window.addEventListener('focus', checkDate)

    return () => {
      clearInterval(timer)

      window.removeEventListener(
        'focus',
        checkDate
      )
    }
  }, [today])

  // Fetch only the selected history type.

  useEffect(() => {
    if (!validRange) return

    let active = true
    let inFlight = false

    async function loadHistory() {
      if (!active || inFlight) return

      inFlight = true

      try {
        const data = personal
          ? await api.getPersonalHistory(from, to)
          : await api.getDepartmentHistory(
            from,
            to,
            'daily'
          )

        if (!active) return

        setResult({
          key: requestKey,
          records: data,
          error: '',
        })
      } catch (err) {
        if (!active) return

        setResult({
          key: requestKey,
          records: [],
          error:
            err.message ||
            'Unable to load attendance history.',
        })
      } finally {
        inFlight = false
      }
    }

    loadHistory()

    function handleVisibility() {
      if (document.visibilityState === 'visible') {
        loadHistory()
      }
    }

    window.addEventListener('focus', loadHistory)

    document.addEventListener(
      'visibilitychange',
      handleVisibility
    )

    return () => {
      active = false

      window.removeEventListener(
        'focus',
        loadHistory
      )

      document.removeEventListener(
        'visibilitychange',
        handleVisibility
      )
    }
  }, [
    requestKey,
    personal,
    from,
    to,
    validRange,
  ])

  function changeTab(nextTab) {
    setTab(nextTab)
    setFilter('All')
  }

  function resetPersonalRange() {
    setPersonalFrom(api.shiftDate(today, -29))
    setPersonalTo(today)
    setFilter('All')
  }

  const departmentName =
    user.department || department || 'Department'

  return (
    <div className="min-h-dvh bg-slate-100 pb-8">

      <AppHeader
        title="Attendance history"
        subtitle={`Attendance records · ${departmentName}`}
      />

      <div className="max-w-md mx-auto px-4
        pt-4 space-y-4">

        {/* Main tabs */}

        <TabSelector
          options={[
            ['personal', 'My history'],
            ['department', 'Department'],
          ]}
          value={tab}
          onChange={changeTab}
        />

        {/* Personal date range */}

        {personal ? (
          <div className="bg-white rounded-xl p-4
            shadow-sm space-y-4">

            <div className="flex items-center
              justify-between gap-2">

              <h2 className="font-semibold text-slate-800">
                Date range
              </h2>

              <button
                type="button"
                onClick={resetPersonalRange}
                className="text-xs font-medium text-teal-600"
              >
                Last 30 days
              </button>

            </div>

            <div className="grid grid-cols-1
              min-[375px]:grid-cols-2 gap-3">

              <div className="min-w-0">

                <label
                  htmlFor="personal-from"
                  className="text-xs font-medium text-slate-500"
                >
                  From
                </label>

                <input
                  id="personal-from"
                  type="date"
                  value={personalFrom}
                  max={today}
                  onChange={(e) =>
                    setPersonalFrom(e.target.value)
                  }
                  className={DATE_INPUT_CLASS}
                />

              </div>

              <div className="min-w-0">

                <label
                  htmlFor="personal-to"
                  className="text-xs font-medium text-slate-500"
                >
                  To
                </label>

                <input
                  id="personal-to"
                  type="date"
                  value={personalTo}
                  min={personalFrom || undefined}
                  max={today}
                  onChange={(e) =>
                    setPersonalTo(e.target.value)
                  }
                  className={DATE_INPUT_CLASS}
                />

              </div>

            </div>

          </div>
        ) : (
          <>
            {/* Department period selection */}

            <TabSelector
              options={[
                ['daily', 'Daily'],
                ['weekly', 'Weekly'],
                ['monthly', 'Monthly'],
              ]}
              value={period}
              onChange={setPeriod}
            />

            <div className="bg-white rounded-xl
              p-4 shadow-sm">

              <label
                htmlFor="history-date"
                className="text-xs font-medium text-slate-500"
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
                  setDate(
                    e.target.value &&
                      e.target.value <= today
                      ? e.target.value
                      : today
                  )
                }
                className={DATE_INPUT_CLASS}
              />

              <p className="text-xs text-slate-500 mt-3">

                {api.formatDate(from)}

                {from !== to &&
                  ` – ${api.formatDate(to)}`}

              </p>

            </div>
          </>
        )}

        {/* Manual refresh */}

        <div className="flex items-center
          justify-between gap-2">

          <p className="text-xs text-slate-500">
            {personal
              ? 'Your attendance history'
              : 'Department attendance statistics'}
          </p>

          <button
            type="button"
            disabled={loading || !validRange}
            onClick={() => setRetry((n) => n + 1)}
            className="flex items-center gap-2
              bg-white border border-slate-200
              rounded-lg px-3 py-2.5
              text-xs font-medium text-teal-600
              disabled:opacity-40"
          >
            <RefreshCw
              size={15}
              className={loading ? 'animate-spin' : ''}
            />

            Refresh

          </button>

        </div>

        {/* Content states */}

        {!validRange ? (
          <div
            role="alert"
            className="rounded-xl bg-amber-50
              border border-amber-200 p-4
              text-sm text-amber-800"
          >
            Select a valid date range.
            The start date must not be after the
            end date, and future dates are unavailable.
          </div>
        ) : loading ? (
          <LoadingState />
        ) : error ? (
          <ErrorState
            message={error}
            onRetry={() => setRetry((n) => n + 1)}
          />
        ) : personal ? (
          <PersonalHistory
            records={records}
            filter={filter}
            setFilter={setFilter}
          />
        ) : (
          <DepartmentHistory
            records={records}
            from={from}
            to={to}
            period={period}
          />
        )}

      </div>
    </div>
  )
}
