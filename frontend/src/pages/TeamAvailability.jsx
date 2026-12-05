
import { useEffect, useState } from 'react'
import { Search, Users, RefreshCw } from 'lucide-react'
import { useAuth } from '../lib/auth'
import * as api from '../lib/api'
import AppHeader from '../components/AppHeader'

const STATUS_STYLES = {
  WIO: 'bg-teal-50 text-teal-700',
  WOO: 'bg-indigo-50 text-indigo-700',
  WFH: 'bg-blue-50 text-blue-700',
  Mix: 'bg-violet-50 text-violet-700',
  'On Leave': 'bg-amber-50 text-amber-700',
  MC: 'bg-red-50 text-red-700',
  Pending: 'bg-slate-100 text-slate-500',
}

const FILTERS = [
  'All',
  'WIO',
  'WOO',
  'WFH',
  'Mix',
  'On Leave',
  'MC',
  'Pending',
]

function visibleStatus(member) {
  return member.status
}

function getDescription(member) {
  switch (member.status) {
    case 'WIO':
      return 'Working in Office'

    case 'WOO':
      return 'Working Out of Office'

    case 'WFH':
      return 'Working from Home'

    case 'Mix': {
      const modes = (member.modes || []).map((mode) =>
        ['WIO', 'WOO', 'WFH'].includes(mode)
          ? mode
          : 'Leave'
      )

      return [...new Set(modes)].join(' + ')
        || 'Mixed arrangement'
    }

    case 'On Leave':
  return 'On Leave'

case 'MC':
  return 'Medical Leave'

    case 'Pending':
      return 'Not submitted yet'

    default:
      return member.status
  }
}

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
  const { user, department } = useAuth()

  const [summary, setSummary] = useState(null)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('All')

  function loadAttendance() {
    setSummary(
      api.getDaySummary(
        api.malaysiaToday(),
        department
      )
    )
  }

  useEffect(() => {
    loadAttendance()

    const timer = setInterval(
      loadAttendance,
      5000
    )

    return () => clearInterval(timer)
  }, [department])

  if (!summary) {
    return (
      <div className="p-6 text-center text-slate-500">
        Loading attendance...
      </div>
    )
  }

  const today = new Date().toLocaleDateString('en-MY', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'Asia/Kuala_Lumpur',
  })

  const filteredMembers = summary.members
    .filter((member) => {
      const matchesSearch = member.name
        .toLowerCase()
        .includes(search.trim().toLowerCase())

      const matchesStatus =
        filter === 'All' ||
        visibleStatus(member) === filter

      return matchesSearch && matchesStatus
    })
    .sort((a, b) => {
      if (a.user_id === user.user_id) return -1
      if (b.user_id === user.user_id) return 1

      return a.name.localeCompare(b.name)
    })

  return (
    <div className="min-h-dvh bg-slate-100 pb-8">

      <AppHeader
        title="Team attendance"
        subtitle={`${today} · ${department}`}
      />

      <div className="max-w-md mx-auto px-4 pt-4 space-y-4">

        {/* Attendance statistics */}
        <div className="grid grid-cols-3 gap-2">
          {[
            ['Members', summary.members.length],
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
              className="bg-white border border-slate-200
              rounded-lg px-2 py-2 text-xs text-slate-600"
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
              onClick={loadAttendance}
              aria-label="Refresh attendance"
              className="bg-white border border-slate-200
              rounded-lg p-2 text-teal-600"
            >
              <RefreshCw size={16} />
            </button>
          </div>
        </div>

        <p className="text-xs text-slate-500">
          Showing {filteredMembers.length} of{' '}
          {summary.members.length} members
        </p>

        {/* Member list */}
        <div className="space-y-2">
          {filteredMembers.map((member) => {
            const status = visibleStatus(member)
            const isMe = member.user_id === user.user_id

            return (
              <div
                key={member.user_id}
                className="flex items-center gap-3
                bg-white rounded-xl p-3 shadow-sm"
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
                  <p className="text-sm font-semibold text-slate-800">
                    {member.name}

                    {isMe && (
                      <span className="ml-1 text-xs
                        font-normal text-teal-600">
                        (You)
                      </span>
                    )}
                  </p>

                  <p className="text-xs text-slate-500 mt-1">
                    {getDescription(member)}
                  </p>
                </div>

                {/* Status badge */}
                <span
                  className={`shrink-0 rounded-lg
                    px-2.5 py-1.5 text-xs font-medium
                    ${STATUS_STYLES[status] ||
                      'bg-slate-100 text-slate-500'}`}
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
          Attendance refreshes automatically.
        </p>

      </div>
    </div>
  )
}
