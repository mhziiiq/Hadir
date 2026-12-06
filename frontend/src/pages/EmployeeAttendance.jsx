
import { useEffect, useState, useRef } from 'react'
import { useAuth } from '../lib/auth'
import * as api from '../lib/attendanceService'
import AppHeader, { Toast, useToast } from '../components/AppHeader'
import StatusList from '../components/StatusList'
import InstallPrompt from '../components/InstallPrompt'
import { Link } from 'react-router-dom'
import { Sunrise, Sunset } from 'lucide-react'

const WORK_MODES = ['WIO', 'WOO', 'WFH']
const MIX_MODES = ['WIO', 'WOO', 'WFH', 'AL', 'EL', 'HL']
const LEAVE_TYPES = ['AL', 'EL', 'HL']

function formatTime(iso) {
  return new Date(iso).toLocaleTimeString('en-MY', {
    timeZone: 'Asia/Kuala_Lumpur',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function SessionSelector({
  title,
  subtitle,
  icon: Icon,
  value,
  onChange,
}) {
  return (
    <div className="mt-4 rounded-xl border border-slate-200 p-3">
      <div className="flex items-center gap-3 mb-3">
        <div className="rounded-xl bg-amber-50 p-2">
          <Icon size={22} className="text-amber-600" />
        </div>

        <div>
          <p className="text-sm font-bold text-slate-700">
            {title}
          </p>

          <p className="text-xs text-slate-500">
            {subtitle}
          </p>
        </div>
      </div>

      <div
        role="group"
        aria-label={title}
        className="grid grid-cols-3 gap-2"
      >
        {MIX_MODES.map((mode) => (
          <button
            key={mode}
            type="button"
            aria-pressed={value === mode}
            onClick={() => onChange(mode)}
            className={`min-h-[44px] rounded-xl py-3
              text-sm font-semibold transition ${
                value === mode
                  ? 'bg-teal-600 text-white'
                  : 'bg-slate-100 text-slate-600'
              }`}
          >
            {mode}
          </button>
        ))}
      </div>
    </div>
  )
}

function MixSummary({ am, pm }) {
  return (
    <div className="grid grid-cols-2 gap-3 mt-3">
      <div className="rounded-xl bg-slate-50 p-3">
        <div className="flex items-center gap-2">
          <Sunrise size={16} className="text-amber-600" />

          <p className="text-xs font-medium text-slate-500">
            AM - Morning
          </p>
        </div>

        <p className="mt-2 text-lg font-bold text-slate-800">
          {am || 'Not selected'}
        </p>
      </div>

      <div className="rounded-xl bg-slate-50 p-3">
        <div className="flex items-center gap-2">
          <Sunset size={16} className="text-amber-600" />

          <p className="text-xs font-medium text-slate-500">
            PM - Afternoon
          </p>
        </div>

        <p className="mt-2 text-lg font-bold text-slate-800">
          {pm || 'Not selected'}
        </p>
      </div>
    </div>
  )
}

export default function EmployeeAttendance() {
  const { user } = useAuth()

  return <AttendanceForm key={user.user_id} />
}

function AttendanceForm() {
  const [today, setToday] = useState(api.malaysiaToday)
  const [record, setRecord] = useState(null)
  const [selected, setSelected] = useState(null)

  const [amStatus, setAmStatus] = useState('')
  const [pmStatus, setPmStatus] = useState('')

  const [confirmedMix, setConfirmedMix] = useState(null)

  const [leaveType, setLeaveType] = useState('')
  const [editing, setEditing] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [retry, setRetry] = useState(0)

  const lock = useRef(false)
  const { message, show } = useToast()

  useEffect(() => {
    function checkDate() {
      setToday(api.malaysiaToday())
    }

    const timer = setInterval(checkDate, 1000)

    window.addEventListener('focus', checkDate)

    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', checkDate)
    }
  }, [])

  useEffect(() => {
    let active = true

    setLoading(true)
    setLoadError('')
    setError('')
    setRecord(null)
    setEditing(false)
    setConfirmedMix(null)
    setAmStatus('')
    setPmStatus('')

    api.getTodayRecord(today)
      .then((r) => {
        if (!active) return

        setRecord(r)
        setSelected(r?.status || null)
        setLeaveType(r?.leave_type || '')
      })
      .catch((err) => {
        if (active) {
          setLoadError(err.message)
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false)
        }
      })

    return () => {
      active = false
    }
  }, [today, retry])

  const mixModes = [amStatus, pmStatus]

  const hasWorkMode = mixModes.some(
    (mode) => WORK_MODES.includes(mode)
  )

  const validMix = api.isValidMix(mixModes)

  const canSubmit =
    !loading &&
    !loadError &&
    !busy &&
    (
      selected === 'Mix'
        ? validMix
        : selected === 'On Leave'
          ? leaveType.trim().length >= 1 &&
            leaveType.trim().length <= 30
          : [...WORK_MODES, 'MC'].includes(selected)
    )

  const hasConfirmedMix =
    record?.status === 'Mix' &&
    confirmedMix !== null &&
    confirmedMix.date === record.date &&
    confirmedMix.updated_at === record.updated_at &&
    record.mix_status?.length === 2 &&
    confirmedMix.am === record.mix_status[0] &&
    confirmedMix.pm === record.mix_status[1]

  async function submit() {
    if (!canSubmit || lock.current) return

    if (today !== api.malaysiaToday()) {
      setToday(api.malaysiaToday())
      return
    }

    lock.current = true

    setBusy(true)
    setError('')

    try {
      const saved = await api.submitAttendance({
        status: selected,
        mix_status: selected === 'Mix'
          ? [amStatus, pmStatus]
          : [],
        leave_type: leaveType,
      })

      if (
        saved.date !== today ||
        api.malaysiaToday() !== today
      ) {
        setToday(api.malaysiaToday())
        setRetry((n) => n + 1)

        show('Attendance saved. Reloading current day.')
        return
      }

      setRecord(saved)
      setEditing(false)
      setConfirmedMix(null)

      if (selected === 'Mix') {
        const orderPreserved =
          saved.status === 'Mix' &&
          saved.mix_status?.length === 2 &&
          saved.mix_status[0] === amStatus &&
          saved.mix_status[1] === pmStatus

        if (!orderPreserved) {
          setError(
            'Attendance was saved, but the AM/PM order could not be verified. Please contact your administrator.'
          )
          return
        }

        setConfirmedMix({
          date: saved.date,
          updated_at: saved.updated_at,
          am: amStatus,
          pm: pmStatus,
        })
      }

      show(
        record
          ? 'Status updated successfully'
          : 'Attendance submitted'
      )
    } catch (err) {
      setError(err.message)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  function startEdit() {
    setError('')
    setEditing(true)
    setSelected(record.status)

    if (hasConfirmedMix) {
      setAmStatus(record.mix_status[0])
      setPmStatus(record.mix_status[1])
    } else {
      setAmStatus('')
      setPmStatus('')
    }

    setLeaveType(record.leave_type || '')
  }

  function selectStatus(status) {
    setSelected(status)
    setError('')

    if (status !== 'Mix') {
      setAmStatus('')
      setPmStatus('')
    }

    if (status !== 'On Leave') {
      setLeaveType('')
    }
  }

  const detail =
    record?.status === 'On Leave'
      ? record.leave_type || ''
      : null

  return (
    <div className="min-h-dvh bg-slate-100 pb-8">
      <AppHeader
        title={
          editing
            ? 'Update work status'
            : "Today's attendance"
        }
        subtitle={new Date(
          today + 'T00:00+08:00'
        ).toLocaleDateString('en-MY', {
          timeZone: 'Asia/Kuala_Lumpur',
          weekday: 'long',
          day: 'numeric',
          month: 'long',
        })}
      />

      <div className="max-w-md mx-auto px-4">

        <InstallPrompt />

        <Link
          to="/"
          className="inline-block mt-4 text-sm
            font-medium text-teal-700"
        >
          Back to Home
        </Link>

        {error && (
          <p
            role="alert"
            className="mt-3 rounded-xl bg-red-50
              p-3 text-sm text-red-700"
          >
            {error}
          </p>
        )}

        {loading ? (
          <p
            role="status"
            className="mt-4 rounded-xl bg-white
              p-4 text-sm"
          >
            Loading attendance...
          </p>
        ) : loadError ? (
          <div className="mt-4 rounded-xl bg-white p-4">

            <p role="alert" className="text-sm text-red-700">
              {loadError}
            </p>

            <button
              disabled={busy}
              onClick={() => setRetry((n) => n + 1)}
              className="mt-3 text-teal-700 font-semibold"
            >
              Retry
            </button>

          </div>
        ) : record && !editing ? (
          <>
            {/* Submitted attendance */}

            <div className="mt-4 bg-teal-50 border
              border-teal-200 text-teal-800
              rounded-xl p-3 text-sm font-medium">

              Attendance submitted

            </div>

            <div className="mt-3 bg-white rounded-2xl
              p-5 shadow-sm">

              <p className="text-sm text-slate-500">
                Current work status
              </p>

              <p className="text-xl font-bold mt-1">
                {record.status}
              </p>

              {record.status === 'Mix' && (
                hasConfirmedMix ? (
                  <MixSummary
                    am={record.mix_status[0]}
                    pm={record.mix_status[1]}
                  />
                ) : (
                  <div className="mt-3 rounded-xl
                    bg-slate-50 p-3">

                    <p className="text-xs text-slate-500">
                      Saved combination
                    </p>

                    <p className="mt-1 text-sm
                      font-semibold text-slate-700">

                      {(record.mix_status || []).join(' + ')}

                    </p>

                    <p className="mt-2 text-xs
                      text-slate-500">

                      AM/PM assignment is not yet verified
                      for this record. Update your work
                      status to specify both sessions.

                    </p>
                  </div>
                )
              )}

              {detail && (
                <p className="text-sm text-slate-500">
                  {detail}
                </p>
              )}

              <p className="text-xs text-slate-400 mt-3">
                Submitted at {formatTime(record.submitted_at)} MYT
              </p>

              {record.updated_at &&
                record.updated_at !== record.submitted_at && (
                  <p className="text-xs text-slate-400">
                    Last updated {formatTime(record.updated_at)} MYT
                  </p>
                )}

              <p className="text-xs text-slate-400">
                You can edit until the end of today.
                Previous attendance records are read-only.
              </p>

              <button
                onClick={startEdit}
                disabled={busy}
                className="w-full mt-4 bg-teal-600
                  text-white font-bold rounded-xl py-3
                  active:scale-95 transition
                  disabled:opacity-40"
              >
                Update work status
              </button>

            </div>
          </>
        ) : (
          <>
            {/* Attendance reporting form */}

            <div className="mt-4 bg-white rounded-2xl
              p-4 shadow-sm">

              <fieldset disabled={busy}>

                <StatusList
                  selected={selected}
                  onSelect={selectStatus}
                />

                {/* AM/PM Mix status */}

                {selected === 'Mix' && (
                  <div className="mt-4 border-t
                    border-slate-100 pt-4">

                    <p className="text-sm font-semibold
                      text-slate-700">

                      Select your AM and PM arrangement

                    </p>

                    <p className="text-xs text-slate-500 mt-1">
                      Choose one status for each session.
                      At least one must be a work arrangement.
                    </p>

                    <SessionSelector
                      title="AM - Morning"
                      subtitle="Select one morning status"
                      icon={Sunrise}
                      value={amStatus}
                      onChange={setAmStatus}
                    />

                    <SessionSelector
                      title="PM - Afternoon"
                      subtitle="Select one afternoon status"
                      icon={Sunset}
                      value={pmStatus}
                      onChange={setPmStatus}
                    />

                    <div className="mt-4">
                      <p className="text-xs font-semibold
                        text-slate-500">

                        Selected arrangement

                      </p>

                      <MixSummary
                        am={amStatus}
                        pm={pmStatus}
                      />
                    </div>

                    <div
                      aria-live="polite"
                      className="mt-3"
                    >
                      {!amStatus || !pmStatus ? (
                        <p className="text-xs text-amber-600">
                          Select both AM and PM statuses.
                        </p>
                      ) : amStatus === pmStatus ? (
                        <p className="text-xs text-amber-600">
                          AM and PM must have different statuses.
                          Use a full-day status if both are the same.
                        </p>
                      ) : !hasWorkMode ? (
                        <p className="text-xs text-amber-600">
                          At least one session must be a work arrangement.
                        </p>
                      ) : validMix ? (
                        <p className="text-xs text-teal-600">
                          Valid AM/PM combination
                        </p>
                      ) : (
                        <p className="text-xs text-amber-600">
                          Please select a valid combination.
                        </p>
                      )}
                    </div>

                  </div>
                )}

                {/* On Leave status */}

                {selected === 'On Leave' && (
                  <div className="mt-4 border-t
                    border-slate-100 pt-4">

                    <label
                      htmlFor="leave-type"
                      className="text-sm font-semibold
                        text-slate-700"
                    >
                      Leave type{' '}
                      <span className="text-red-500">*</span>
                    </label>

                    <input
                      id="leave-type"
                      value={leaveType}
                      onChange={(e) =>
                        setLeaveType(e.target.value.toUpperCase())
                      }
                      placeholder="AL, EL or HL"
                      autoComplete="off"
                      autoCapitalize="characters"
                      aria-required="true"
                      maxLength={30}
                      className="mt-2 w-full min-h-[44px]
                        rounded-xl border border-slate-200
                        px-3 py-2 text-base"
                    />

                    <div className="flex gap-2 mt-2">

                      {LEAVE_TYPES.map((type) => (
                        <button
                          key={type}
                          type="button"
                          onClick={() => setLeaveType(type)}
                          aria-pressed={leaveType === type}
                          className={`flex-1 min-h-[44px]
                            rounded-xl py-2 text-sm
                            font-semibold transition ${
                              leaveType === type
                                ? 'bg-teal-600 text-white'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                        >
                          {type}
                        </button>
                      ))}

                    </div>
                  </div>
                )}

              </fieldset>

              <p className="text-xs text-slate-400 mt-4">
                One response per day. Update anytime today.
              </p>

              <button
                onClick={submit}
                disabled={!canSubmit}
                className="w-full mt-3 bg-teal-600
                  text-white font-bold rounded-xl py-3
                  disabled:opacity-40 active:scale-95 transition"
              >
                {busy
                  ? 'Saving...'
                  : record
                    ? 'Confirm update'
                    : 'Submit attendance'}
              </button>

              {record && editing && (
                <button
                  disabled={busy}
                  onClick={() => {
                    setEditing(false)
                    setError('')
                  }}
                  className="w-full mt-2 min-h-[44px]
                    text-sm text-slate-500 py-3"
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
