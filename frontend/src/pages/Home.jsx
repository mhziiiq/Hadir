import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ClipboardCheck,
  Users,
  ChevronRight,
  RefreshCw,
  Sunrise,
  Sunset,
} from 'lucide-react'
import { useAuth } from '../lib/auth'
import * as attendanceApi from '../lib/attendanceService'
import * as departmentApi from '../lib/departmentAttendanceService'
import AppHeader from '../components/AppHeader'

const COLORS = {
  WIO: '#0D9488',
  WOO: '#6366F1',
  WFH: '#3B82F6',
  Mix: '#8B5CF6',
  'On Leave': '#F59E0B',
  MC: '#EF4444',
  Pending: '#94A3B8',
}

export default function Home() {
  const { user } = useAuth()

  return <HomeContent key={user.user_id} />
}

function HomeContent() {
  const { user, department } = useAuth()

  const [summary, setSummary] = useState(null)
  const [record, setRecord] = useState(null)
  const [today, setToday] = useState(
    attendanceApi.malaysiaToday
  )

  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    let active = true
    let inFlight = false

    async function load() {
      if (!active || inFlight) return

      inFlight = true
      setRefreshing(true)

      const requestDate = attendanceApi.malaysiaToday()

      try {
        const [nextSummary, nextRecord] =
          await Promise.all([
            departmentApi.getDaySummary(),
            attendanceApi.getTodayRecord(requestDate),
          ])

        if (!active) return

        if (
          requestDate !== attendanceApi.malaysiaToday()
        ) {
          setSummary(null)
          setRecord(null)
          setLoading(true)
          return
        }

        // An eligible caller should appear in the roster.
        if (
          !nextSummary.members.some(
            (member) => member.user_id === user.user_id
          )
        ) {
          throw new Error(
            'Your account is not eligible to view department attendance.'
          )
        }

        setSummary(nextSummary)
        setRecord(nextRecord)
        setToday(requestDate)
        setError('')
        setLoading(false)
      } catch (err) {
        if (!active) return

        setSummary(null)
        setRecord(null)
        setError(
          err.message || 'Unable to load attendance.'
        )
        setLoading(false)
      } finally {
        inFlight = false

        if (active) {
          setRefreshing(false)
        }
      }
    }

    load()

    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        load()
      }
    }, 5000)

    function handleVisibility() {
      if (document.visibilityState === 'visible') {
        load()
      }
    }

    window.addEventListener('focus', load)

    document.addEventListener(
      'visibilitychange',
      handleVisibility
    )

    return () => {
      active = false
      clearInterval(timer)

      window.removeEventListener('focus', load)

      document.removeEventListener(
        'visibilitychange',
        handleVisibility
      )
    }
  }, [user.user_id, user.department_id, retry])

  useEffect(() => {
    function checkDate() {
      const currentDate = attendanceApi.malaysiaToday()

      if (currentDate !== today) {
        setToday(currentDate)
        setSummary(null)
        setRecord(null)
        setError('')
        setLoading(true)
        setRetry((n) => n + 1)
      }
    }

    const timer = setInterval(checkDate, 1000)

    window.addEventListener('focus', checkDate)

    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', checkDate)
    }
  }, [today])

  const dateLabel = new Date(
    today + 'T00:00+08:00'
  ).toLocaleDateString('en-MY', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'Asia/Kuala_Lumpur',
  })

  const hour = Number(
    new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      hourCycle: 'h23',
      timeZone: 'Asia/Kuala_Lumpur',
    }).format(new Date())
  )

  const greeting =
    hour < 12
      ? 'Good morning'
      : hour < 18
        ? 'Good afternoon'
        : 'Good evening'

  const departmentName =
    user.department || department || 'Department'

  const total = summary?.total ?? 0
  const responded = summary?.responded.length ?? 0
  const pending = summary?.pending.length ?? 0

  let angle = 0

  const segments = (summary?.totals || [])
    .filter((item) => item.count > 0)
    .map((item) => {
      const start = angle

      angle += (item.count / total) * 360

      return `${COLORS[item.status]} ${start}deg ${angle}deg`
    })

  const chartBackground =
    total > 0 && segments.length > 0
      ? `conic-gradient(${segments.join(', ')})`
      : '#E2E8F0'

  const personalStatus =
    record?.status || 'Not submitted'

  const personalPeriods = attendanceApi.getMixPeriods(record)

  const personalDetail =
    record?.status === 'Mix'
      ? attendanceApi.getMixDescription(record)
      : record?.status === 'On Leave'
        ? record.leave_type || ''
        : ''

  return (
    <div className="min-h-dvh bg-slate-100 pb-8">

      <AppHeader
        title={`${greeting}, ${user.name.split(' ')[0]}!`}
        subtitle={`${dateLabel} \u00B7 ${departmentName}`}
      />

      <div className="max-w-md mx-auto px-4 pt-4 space-y-4">

        {loading ? (
          <div
            role="status"
            className="bg-white rounded-2xl p-6
              text-center shadow-sm"
          >
            <RefreshCw
              size={24}
              className="mx-auto mb-3 text-teal-600
                animate-spin"
            />

            <p className="text-sm text-slate-500">
              Loading your dashboard...
            </p>
          </div>
        ) : error ? (
          <div className="bg-white rounded-2xl p-5 shadow-sm">

            <p className="font-semibold text-slate-800">
              Unable to load dashboard
            </p>

            <p
              role="alert"
              className="mt-2 text-sm text-red-700"
            >
              {error}
            </p>

            <button
              type="button"
              disabled={refreshing}
              onClick={() => {
                setLoading(true)
                setError('')
                setRetry((n) => n + 1)
              }}
              className="mt-4 w-full rounded-xl
                bg-teal-600 text-white py-3
                text-sm font-semibold disabled:opacity-40"
            >
              Retry
            </button>
          </div>
        ) : summary ? (
          <>
            {/* Personal attendance */}

            <div className="bg-white rounded-2xl p-4 shadow-sm">

              <p className="text-sm font-semibold text-slate-700">
                My attendance
              </p>

              <div className="flex items-center justify-between my-4 gap-3">

                <div className="min-w-0">

                  <p
                    className="text-xl font-bold"
                    style={{
                      color:
                        COLORS[record?.status] || '#64748B',
                    }}
                  >
                    {personalStatus}
                  </p>

                  {personalDetail && !personalPeriods && (
                    <p className="text-sm text-slate-600 mt-1 break-words">
                      {personalDetail}
                    </p>
                  )}

                  <p className="text-xs text-slate-500 mt-1">
                    {record
                      ? 'Attendance submitted for today'
                      : 'Select your work arrangement'}
                  </p>

                </div>

                <ClipboardCheck
                  size={32}
                  className="text-teal-600 shrink-0"
                />

              </div>

              {personalPeriods && (
                <div className="grid grid-cols-2 gap-3 mb-4">
                  {[
                    ['AM - Morning', personalPeriods.am, Sunrise],
                    ['PM - Afternoon', personalPeriods.pm, Sunset],
                  ].map(([label, mode, Icon]) => (
                    <div key={label} className="min-w-0 rounded-xl bg-slate-50 p-3">
                      <div className="flex items-center gap-2">
                        <Icon size={16} className="text-amber-600 shrink-0" />
                        <p className="text-xs text-slate-500">{label}</p>
                      </div>
                      <p className="mt-2 text-lg font-bold text-slate-800">{mode}</p>
                    </div>
                  ))}
                </div>
              )}

              <Link
                to="/attendance"
                className="block text-center bg-teal-600
                  text-white font-semibold rounded-xl py-3"
              >
                {record
                  ? 'Update work status'
                  : 'Submit attendance'}
              </Link>

            </div>

            {/* Department statistics */}

            <div className="flex items-center justify-between">

              <h2 className="font-semibold text-slate-800">
                Department overview
              </h2>

              <button
                type="button"
                disabled={refreshing}
                onClick={() => setRetry((n) => n + 1)}
                aria-label="Refresh dashboard"
                className="bg-white border border-slate-200
                  rounded-lg p-2 text-teal-600
                  disabled:opacity-50"
              >
                <RefreshCw
                  size={16}
                  className={
                    refreshing ? 'animate-spin' : ''
                  }
                />
              </button>

            </div>

            <div className="grid grid-cols-2 gap-3">

              {[
                ['Total members', total],
                ['Responded', responded],
                ['Pending', pending],
                [
                  'Response rate',
                  summary.responseRate === null
                    ? 'N/A'
                    : `${summary.responseRate}%`,
                ],
              ].map(([label, value]) => (
                <div
                  key={label}
                  className="bg-white rounded-xl p-4 shadow-sm"
                >
                  <p className="text-xs text-slate-500">
                    {label}
                  </p>

                  <p className="text-2xl font-bold text-teal-700 mt-1">
                    {value}
                  </p>
                </div>
              ))}

            </div>

            {/* Attendance breakdown */}

            <div className="bg-white rounded-2xl p-4 shadow-sm">

              <h2 className="font-semibold text-slate-800">
                Today's attendance breakdown
              </h2>

              <div className="flex items-center gap-4 mt-5">

                {/* Donut chart */}

                <div
                  role="img"
                  aria-label={`Attendance breakdown for ${total} members`}
                  className="relative w-28 h-28
                    sm:w-32 sm:h-32 shrink-0
                    rounded-full flex items-center
                    justify-center"
                  style={{ background: chartBackground }}
                >
                  <div className="w-20 h-20
                    sm:w-24 sm:h-24 rounded-full
                    bg-white flex flex-col
                    items-center justify-center">

                    <p className="text-2xl font-bold text-slate-800">
                      {total}
                    </p>

                    <p className="text-xs text-slate-500">
                      Members
                    </p>

                  </div>
                </div>

                {/* Chart legend */}

                <div className="flex-1 min-w-0 space-y-2">

                  {summary.totals.map((item) => (
                    <div
                      key={item.status}
                      className="flex items-center gap-2"
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{
                          backgroundColor: COLORS[item.status],
                        }}
                      />

                      <span className="text-xs text-slate-600 flex-1">
                        {item.status}
                      </span>

                      <span className="text-xs font-semibold text-slate-800">
                        {item.count}
                      </span>
                    </div>
                  ))}

                </div>

              </div>

              <p className="mt-4 text-xs text-slate-400">
                Leave categories are grouped for privacy.
              </p>

            </div>

            {/* Team attendance shortcut */}

            <Link
              to="/team"
              className="flex items-center gap-3 bg-white
                rounded-xl p-4 shadow-sm"
            >
              <Users
                size={22}
                className="text-teal-600 shrink-0"
              />

              <span className="flex-1 text-sm font-semibold text-slate-700">
                View today's team attendance
              </span>

              <ChevronRight
                size={18}
                className="text-slate-400 shrink-0"
              />
            </Link>

            <p className="text-center text-xs text-slate-400">
              Attendance refreshes automatically.
            </p>

          </>
        ) : null}

      </div>
    </div>
  )
}
