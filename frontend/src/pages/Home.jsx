
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ClipboardCheck, Users, ChevronRight } from 'lucide-react'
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
  Pending: '#94A3B8',
}

export default function Home() {
  const { user, department } = useAuth()

  const [summary, setSummary] = useState(null)
  const [record, setRecord] = useState(null)

  useEffect(() => {
    const load = () => {
      setSummary(
        api.getDaySummary(api.malaysiaToday(), department)
      )
      setRecord(api.getTodayRecord(user.user_id))
    }

    load()

    const timer = setInterval(load, 5000)
    return () => clearInterval(timer)
  }, [department, user.user_id])

  if (!summary) return null

  const total = summary.members.length
  const responded = summary.responded.length
  const pending = summary.pending.length

  const today = new Date().toLocaleDateString('en-MY', {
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

  let angle = 0

  const segments = summary.totals
    .filter((item) => item.count > 0)
    .map((item) => {
      const start = angle
      angle += (item.count / total) * 360
      return `${COLORS[item.status]} ${start}deg ${angle}deg`
    })

  const chartBackground = total
    ? `conic-gradient(${segments.join(', ')})`
    : '#E2E8F0'

  const personalStatus = record
    ? record.status === 'Mix'
      ? (record.modes || []).join(' + ')
      : record.status
    : 'Not submitted'

  return (
    <div className="min-h-dvh bg-slate-100 pb-8">
      <AppHeader
        title={`${greeting}, ${user.name.split(' ')[0]}!`}
        subtitle={`${today} · ${department}`}
      />

      <div className="max-w-md mx-auto px-4 pt-4 space-y-4">

        {/* Personal attendance */}
        <div className="bg-white rounded-2xl p-4 shadow-sm">
          <p className="text-sm font-semibold text-slate-700">
            My attendance
          </p>

          <div className="flex items-center justify-between my-4">
            <div>
              <p
                className="text-xl font-bold"
                style={{
                  color: COLORS[record?.status] || '#64748B',
                }}
              >
                {personalStatus}
              </p>

              <p className="text-xs text-slate-500 mt-1">
                {record
                  ? 'Attendance submitted for today'
                  : 'Select your work arrangement'}
              </p>
            </div>

            <ClipboardCheck
              size={32}
              className="text-teal-600"
            />
          </div>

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
        <h2 className="font-semibold text-slate-800">
          Department overview
        </h2>

        <div className="grid grid-cols-2 gap-3">
          {[
            ['Total members', total],
            ['Responded', responded],
            ['Pending', pending],
            ['Response rate', `${summary.responseRate}%`],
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

          <div className="flex items-center gap-5 mt-5">

            {/* Donut chart */}
            <div
              className="relative w-32 h-32 shrink-0
              rounded-full flex items-center justify-center"
              style={{ background: chartBackground }}
            >
              <div className="w-24 h-24 rounded-full
                bg-white flex flex-col items-center justify-center">
                <p className="text-2xl font-bold text-slate-800">
                  {total}
                </p>
                <p className="text-xs text-slate-500">
                  Members
                </p>
              </div>
            </div>

            {/* Chart legend */}
            <div className="flex-1 space-y-2">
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
        </div>

        {/* Team attendance shortcut */}
        <Link
          to="/team"
          className="flex items-center gap-3 bg-white
          rounded-xl p-4 shadow-sm"
        >
          <Users size={22} className="text-teal-600" />

          <span className="flex-1 text-sm font-semibold text-slate-700">
            View today's team attendance
          </span>

          <ChevronRight
            size={18}
            className="text-slate-400"
          />
        </Link>

      </div>
    </div>
  )
}
