
import { useEffect, useState } from 'react'
import { Search, Users, RefreshCw } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { malaysiaToday } from '../lib/attendanceService'
import {
  getDaySummary,
  getSharedDescription,
  getSharedMixPeriods,
  SHARED_STATUSES,
} from '../lib/departmentAttendanceService'
import AppHeader from '../components/AppHeader'

const STATUS_STYLES = {
  WIO: 'bg-teal-50 text-teal-700',
  WOO: 'bg-indigo-50 text-indigo-700',
  WFH: 'bg-blue-50 text-blue-700',
  Mix: 'bg-violet-50 text-violet-700',
  'On Leave': 'bg-amber-50 text-amber-700',
  Pending: 'bg-slate-100 text-slate-500',
}

const FILTERS = ['All', ...SHARED_STATUSES]

function getInitials(name) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase()
}

export default function TeamAvailability() {
  const { user } = useAuth()

  return <TeamContent key={user.user_id} />
}

function TeamContent() {
  const { user, department } = useAuth()

  const [summary, setSummary] = useState(null)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('All')
  const [today, setToday] = useState(malaysiaToday)

  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    let active = true
    let inFlight = false

    async function loadAttendance() {
      if (!active || inFlight) return

      inFlight = true
      setRefreshing(true)

      const requestDate = malaysiaToday()

      try {
        const nextSummary = await getDaySummary()

        if (!active) return

        if (requestDate !== malaysiaToday()) {
          setSummary(null)
          setLoading(true)
          return
        }

        // Eligible callers must appear in their own roster.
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
        setToday(requestDate)
        setError('')
        setLoading(false)
      } catch (err) {
        if (!active) return

        setSummary(null)
        setError(
          err.message || 'Unable to load team attendance.'
        )
        setLoading(false)
      } finally {
        inFlight = false

        if (active) {
          setRefreshing(false)
        }
      }
    }

    loadAttendance()

    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadAttendance()
      }
    }, 5000)

    function handleVisibility() {
      if (document.visibilityState === 'visible') {
        loadAttendance()
      }
    }

    window.addEventListener('focus', loadAttendance)

    document.addEventListener(
      'visibilitychange',
      handleVisibility
    )

    return () => {
      active = false

      clearInterval(timer)

      window.removeEventListener(
        'focus',
        loadAttendance
      )

      document.removeEventListener(
        'visibilitychange',
        handleVisibility
      )
    }
  }, [user.user_id, user.department_id, retry])

  useEffect(() => {
    function checkDate() {
      const currentDate = malaysiaToday()

      if (currentDate !== today) {
        setToday(currentDate)
        setSummary(null)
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

  const departmentName =
    user.department || department || 'Department'

  const filteredMembers = (summary?.members || [])
    .filter((member) => {
      const matchesSearch = member.name
        .toLowerCase()
        .includes(search.trim().toLowerCase())

      const matchesStatus =
        filter === 'All' ||
        member.status === filter

      return matchesSearch && matchesStatus
    })
    .sort((a, b) => {
      if (a.user_id === b.user_id) return 0
      if (a.user_id === user.user_id) return -1
      if (b.user_id === user.user_id) return 1

      return a.name.localeCompare(b.name)
    })

  return (
    <div className="min-h-dvh bg-slate-100 pb-8">

      <AppHeader
        title="Team attendance"
        subtitle={`${dateLabel} · ${departmentName}`}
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
              Loading team attendance...
            </p>
          </div>
        ) : error ? (
          <div className="bg-white rounded-2xl p-5 shadow-sm">

            <p className="font-semibold text-slate-800">
              Unable to load team attendance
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
            {/* Attendance statistics */}

            <div className="grid grid-cols-3 gap-2">

              {[
                ['Members', summary.total],
                ['Responded', summary.responded.length],
                ['Pending', summary.pending.length],
              ].map(([label, value]) => (
                <div
                  key={label}
                  className="bg-white rounded-xl p-3
                    text-center shadow-sm"
                >
                  <p className="text-2xl font-bold text-teal-700">
                    {value}
                  </p>

                  <p className="text-xs text-slate-500 mt-1">
                    {label}
                  </p>
                </div>
              ))}

            </div>

            {/* Search bar */}

            <div className="relative">

              <Search
                size={19}
                className="absolute left-3 top-1/2
                  -translate-y-1/2 text-slate-400"
              />

              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search team members..."
                aria-label="Search team members"
                className="w-full bg-white border
                  border-slate-200 rounded-xl
                  pl-10 pr-4 py-3 text-sm
                  outline-none focus:border-teal-500"
              />

            </div>

            {/* Filter and refresh */}

            <div className="flex items-center justify-between gap-2">

              <h2 className="font-semibold text-slate-800">
                Team members
              </h2>

              <div className="flex items-center gap-2">

                <select
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  aria-label="Filter attendance status"
                  className="bg-white border border-slate-200
                    rounded-lg px-2 py-2 text-xs text-slate-600
                    min-h-[44px]"
                >
                  {FILTERS.map((status) => (
                    <option key={status} value={status}>
                      {status === 'All'
                        ? 'All statuses'
                        : status}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  disabled={refreshing}
                  onClick={() => setRetry((n) => n + 1)}
                  aria-label="Refresh attendance"
                  className="bg-white border border-slate-200
                    rounded-lg p-2 text-teal-600
                    min-h-[44px] min-w-[44px]
                    flex items-center justify-center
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
            </div>

            <p className="text-xs text-slate-500">
              Showing {filteredMembers.length} of{' '}
              {summary.total} members
            </p>

            {/* Member list */}

            <div className="space-y-2">

              {filteredMembers.map((member) => {
                const status = member.status

                const isMe =
                  member.user_id === user.user_id

                return (
                  <div
                    key={member.user_id}
                    className={`flex items-center gap-3
                      bg-white rounded-xl p-3 shadow-sm ${isMe
                        ? 'ring-1 ring-teal-200'
                        : ''
                      }`}
                  >
                    {/* Avatar */}

                    <div className="w-11 h-11 shrink-0
                      rounded-full bg-teal-50 text-teal-700
                      flex items-center justify-center
                      font-semibold text-sm">

                      {getInitials(member.name)}

                    </div>

                    {/* Member information */}

                    <div className="flex-1 min-w-0">

                      <p className="text-sm font-semibold
                        text-slate-800 break-words">

                        {member.name}

                        {isMe && (
                          <span className="ml-1 text-xs
                            font-normal text-teal-600">

                            (You)

                          </span>
                        )}

                      </p>


                      {getSharedMixPeriods(member) ? (
                        <div className="grid grid-cols-2 gap-1.5 mt-2">
                          {['am', 'pm'].map((period) => (
                            <div
                              key={period}
                              className="min-w-0 rounded-lg
          bg-slate-50 px-2 py-1.5"
                            >
                              <p className="text-[10px] font-medium
          text-slate-400">
                                {period.toUpperCase()}
                              </p>

                              <p className="text-xs font-semibold
          text-slate-700 break-words">
                                {getSharedMixPeriods(member)[period]}
                              </p>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-slate-500
    mt-1 break-words">
                          {getSharedDescription(member)}
                        </p>
                      )}


                    </div>

                    {/* Status badge */}

                    <span
                      className={`shrink-0 rounded-lg
                        px-2.5 py-1.5 text-xs font-medium
                        ${STATUS_STYLES[status] ||
                        'bg-slate-100 text-slate-500'
                        }`}
                    >
                      {status}
                    </span>

                  </div>
                )
              })}

            </div>

            {/* Empty state */}

            {filteredMembers.length === 0 && (
              <div className="bg-white rounded-2xl
                p-8 text-center shadow-sm">

                <Users
                  size={32}
                  className="mx-auto text-slate-300 mb-3"
                />

                <p className="font-semibold text-slate-700">
                  No matching members
                </p>

                <p className="text-xs text-slate-500 mt-1">
                  Try another search or attendance status.
                </p>

                <button
                  type="button"
                  onClick={() => {
                    setSearch('')
                    setFilter('All')
                  }}
                  className="mt-4 text-sm
                    font-medium text-teal-600"
                >
                  Clear filters
                </button>

              </div>
            )}

            <p className="text-center text-xs text-slate-400">
              Leave categories are grouped for privacy.
              Attendance refreshes automatically.
            </p>

          </>
        ) : null}

      </div>
    </div>
  )
}
