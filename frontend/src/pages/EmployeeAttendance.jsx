import { useEffect, useState } from 'react'
import { useAuth } from '../lib/auth'
import * as api from '../lib/api'
import AppHeader, { Toast, useToast } from '../components/AppHeader'
import StatusList from '../components/StatusList'
import InstallPrompt from '../components/InstallPrompt'
import { useNavigate } from 'react-router-dom'

const WORK_MODES = ['WIO', 'WOO', 'WFH']
const MIX_MODES = ['WIO', 'WOO', 'WFH', 'AL', 'EL', 'HL']
const LEAVE_TYPES = ['AL', 'EL', 'HL']

function formatTime(iso) {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

export default function EmployeeAttendance() {
  const { user, signOut } = useAuth()
  const navigate = useNavigate()
  const [record, setRecord] = useState(null)
  const [selected, setSelected] = useState(null)
  const [modes, setModes] = useState([])
  const [leaveType, setLeaveType] = useState('')
  const [editing, setEditing] = useState(false)
  const { message, show } = useToast()

  const load = () => {
    const r = api.getTodayRecord(user.user_id)
    setRecord(r)
    setSelected(r?.status || null)
    setModes(r?.modes || [])
    setLeaveType(r?.leave_type || '')
    setEditing(false)
  }
  useEffect(load, [user.user_id])

  const hasWorkMode = modes.some((m) => WORK_MODES.includes(m))

  const canSubmit =
    selected === 'Mix'
      ? modes.length >= 2 && hasWorkMode
      : selected === 'On Leave'
        ? !!leaveType.trim()
        : !!selected

  const submit = () => {
    if (!canSubmit) return
    const payload = { status: selected }
    if (selected === 'Mix') payload.modes = modes
    if (selected === 'On Leave') payload.leave_type = leaveType
    const saved = api.submitAttendance(user.user_id, payload)
    setRecord(saved)
    setEditing(false)
    show(record ? 'Status updated successfully ✅' : 'Attendance submitted ✅')
  }

  const startEdit = () => {
    setEditing(true)
    setSelected(record.status)
    setModes(record.modes || [])
    setLeaveType(record.leave_type || '')
  }

  const detail =
    record?.status === 'Mix'
      ? (record.modes || []).join(' + ')
      : record?.status === 'On Leave'
        ? record.leave_type || ''
        : null

  const today = api.malaysiaToday()

  return (
    <div className="min-h-dvh bg-slate-100 pb-8">
      <AppHeader
        title={editing ? 'Update work status' : "Today's attendance"}
        subtitle={new Date(today + 'T00:00+08:00').toLocaleDateString('en-MY', {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
        })}
        right={
          <button
            onClick={() => {
              signOut()
              navigate('/login')
            }}
            className="text-sm text-teal-100 underline"
          >
            Sign out
          </button>
        }
      />
      <div className="max-w-md mx-auto px-4">
        <InstallPrompt />

        {record && !editing ? (
          <>
            {/* 04 / Submitted attendance — same-day editing, one record per day */}
            <div className="mt-4 bg-teal-50 border border-teal-200 text-teal-800 rounded-xl p-3 text-sm font-medium">
              Attendance submitted ✓
            </div>
            <div className="mt-3 bg-white rounded-2xl p-5 shadow-sm">
              <p className="text-sm text-slate-500">Current work status</p>
              <p className="text-xl font-bold mt-1">{record.status}</p>
              {detail && <p className="text-sm text-slate-500">{detail}</p>}
              <p className="text-xs text-slate-400 mt-3">
                Submitted at {formatTime(record.submitted_at)}
              </p>
              <p className="text-xs text-slate-400">
                You can edit until the end of today. Previous attendance records are read-only.
              </p>
              <button
                onClick={startEdit}
                className="w-full mt-4 bg-teal-600 text-white font-bold rounded-xl py-3 active:scale-95 transition"
              >
                Update work status
              </button>
            </div>
          </>
        ) : (
          <>
            {/* 01–03 / Standard, mixed, leave reporting */}
            <div className="mt-4 bg-white rounded-2xl p-4 shadow-sm">
              <StatusList
                selected={selected}
                onSelect={(s) => {
                  setSelected(s)
                  if (s !== 'Mix') setModes([])
                  if (s !== 'On Leave') setLeaveType('')
                }}
              />

              {/* Conditional input: Mix — select at least two work modes */}

              {/* Conditional input: Mix */}
              {selected === 'Mix' && (
                <div className="mt-4 border-t border-slate-100 pt-4">
                  <p className="text-sm font-semibold text-slate-700">
                    Select at least two options
                  </p>

                  <p className="text-xs text-slate-500 mt-1">
                    Include at least one work arrangement.
                  </p>

                  {[
                    {
                      title: 'Work arrangement',
                      options: MIX_MODES.slice(0, 3),
                    },
                    {
                      title: 'Leave type',
                      options: MIX_MODES.slice(3),
                    },
                  ].map((group) => (
                    <div key={group.title} className="mt-4">
                      <p className="text-xs font-semibold text-slate-500 mb-2">
                        {group.title}
                      </p>

                      <div className="grid grid-cols-3 gap-2">
                        {group.options.map((m) => {
                          const on = modes.includes(m)

                          return (
                            <button
                              key={m}
                              type="button"
                              aria-pressed={on}
                              onClick={() =>
                                setModes((prev) =>
                                  prev.includes(m)
                                    ? prev.filter((x) => x !== m)
                                    : [...prev, m]
                                )
                              }
                              className={`rounded-xl py-3 text-sm font-semibold transition ${on
                                ? 'bg-teal-600 text-white'
                                : 'bg-slate-100 text-slate-500'
                                }`}
                            >
                              {m}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  ))}

                  {modes.length > 0 && (
                    <div className="mt-4 bg-slate-50 rounded-xl p-3">
                      <p className="text-xs text-slate-500">
                        Selected combination
                      </p>
                      <p className="text-sm font-semibold text-slate-700 mt-1">
                        {modes.join(' + ')}
                      </p>
                    </div>
                  )}

                  {modes.length < 2 ? (
                    <p className="mt-2 text-xs text-amber-600">
                      Select {2 - modes.length} more option(s).
                    </p>
                  ) : !hasWorkMode ? (
                    <p className="mt-2 text-xs text-amber-600">
                      Include at least one work arrangement.
                    </p>
                  ) : (
                    <p className="mt-2 text-xs text-teal-600">
                      Valid combination ✓
                    </p>
                  )}
                </div>
              )}


              {/* Conditional input: On Leave — leave type */}
              {selected === 'On Leave' && (
                <div className="mt-4 border-t border-slate-100 pt-4">
                  <label
                    htmlFor="leave-type"
                    className="text-sm font-semibold text-slate-700"
                  >
                    Leave type <span className="text-red-500">*</span>
                  </label>
                  <input
                    id="leave-type"
                    value={leaveType}
                    onChange={(e) => setLeaveType(e.target.value.toUpperCase())}
                    placeholder="AL, EL or HL"
                    autoComplete="off"
                    autoCapitalize="characters"
                    aria-required="true"
                    className="mt-2 w-full min-h-[44px] rounded-xl border border-slate-200 px-3 py-2 text-base"
                  />
                  <div className="flex gap-2 mt-2">
                    {LEAVE_TYPES.map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setLeaveType(t)}
                        aria-pressed={leaveType === t}
                        className={`flex-1 min-h-[44px] rounded-xl py-2 text-sm font-semibold transition ${leaveType === t
                          ? 'bg-teal-600 text-white'
                          : 'bg-slate-100 text-slate-600'
                          }`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <p className="text-xs text-slate-400 mt-4">
                One response per day. Update anytime today.
              </p>
              <button
                onClick={submit}
                disabled={!canSubmit}
                className="w-full mt-3 bg-teal-600 text-white font-bold rounded-xl py-3 disabled:opacity-40 active:scale-95 transition"
              >
                {record ? 'Confirm update' : 'Submit attendance'}
              </button>
              {record && editing && (
                <button
                  onClick={() => setEditing(false)}
                  className="w-full mt-2 min-h-[44px] text-sm text-slate-500 py-3"
                >
                  Cancel
                </button>
              )}
            </div>
          </>
        )}
        <Toast message={message} />
      </div>
    </div>
  )
}
