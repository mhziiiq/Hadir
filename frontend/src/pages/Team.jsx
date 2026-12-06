
import { useState, useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import {
  UserPlus,
  Search,
  Users,
  Pencil,
  UserMinus,
  UserCheck,
  ArrowLeft,
  X,
  KeyRound,
  Copy,
  Clock,
  Check,
} from 'lucide-react'

import { useAuth } from '../lib/auth'
import * as api from '../lib/employeeService'
import AppHeader from '../components/AppHeader'

const INPUT_STYLE =
  'w-full rounded-xl border border-slate-200 ' +
  'px-3 py-3 text-sm outline-none focus:border-teal-500'
const ACTIVATION_STYLES = {
  activated: {
    label: 'Activated',
    className: 'bg-green-50 text-green-700',
  },
  not_activated: {
    label: 'Not activated',
    className: 'bg-slate-100 text-slate-600',
  },
  inactive: {
    label: 'Inactive',
    className: 'bg-red-50 text-red-600',
  },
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

function StatCard({ label, value }) {
  return (
    <div className="bg-white rounded-xl
      p-3 shadow-sm text-center">

      <p className="text-2xl font-bold text-teal-700">
        {value}
      </p>

      <p className="text-xs text-slate-500 mt-1">
        {label}
      </p>
    </div>
  )
}

function ActivationBadge({ status }) {
  const config =
    ACTIVATION_STYLES[status] ||
    ACTIVATION_STYLES.not_activated

  return (
    <span
      className={`inline-flex items-center
        gap-1 rounded-full px-2 py-1
        text-[10px] font-semibold
        ${config.className}`}
    >
      {status === 'activated' && (
        <Check size={11} />
      )}


      {config.label}
    </span>
  )
}

export default function Team() {
  const { user, isAdmin } = useAuth()
  if (!user || !isAdmin) return null
  return <MemberManager key={`${user.user_id}:${user.department_id}`} />
}

function MemberManager() {
  const { department, user, isAdmin } = useAuth()
  const [members, setMembers] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [busy, setBusy] = useState(false)
  const [search, setSearch] = useState('')
  const [showRegister, setShowRegister] = useState(false)
  const [newName, setNewName] = useState('')
  const [editing, setEditing] = useState(null)
  const [editName, setEditName] = useState('')
  const [confirmMember, setConfirmMember] = useState(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [activationModal, setActivationModal] = useState(null)
  const [confirmActivation, setConfirmActivation] = useState(null)
  const [copied, setCopied] = useState(false)
  const lock = useRef(false)
  const request = useRef(null)
  const refreshId = useRef(0)
  const mounted = useRef(false)

  const filteredMembers = members.filter(member =>
    member.name.toLowerCase().includes(search.trim().toLowerCase())
  ).sort((a, b) => a.role !== b.role
    ? (a.role === 'admin' ? -1 : 1)
    : Number(b.is_active) - Number(a.is_active) || a.name.localeCompare(b.name))

  async function refresh() {
    if (!mounted.current) return
    const id = ++refreshId.current
    setLoading(true)
    setLoadError('')
    try {
      const result = await api.getDepartmentMembers()
      if (!result.some(m => m.user_id === user.user_id && m.role === 'admin' && m.is_active && m.activated)) {
        throw new Error('Unable to verify department access. Please sign in again.')
      }
      if (mounted.current && id === refreshId.current) setMembers(result)
    } catch (err) {
      if (mounted.current && id === refreshId.current) {
        setMembers([])
        setLoadError(err.message || 'Unable to load members.')
      }
    } finally {
      if (mounted.current && id === refreshId.current) setLoading(false)
    }
  }

  useEffect(() => {
    mounted.current = true
    refresh()
    const focus = () => { if (!lock.current) refresh() }
    window.addEventListener('focus', focus)
    return () => {
      mounted.current = false
      ++refreshId.current
      window.removeEventListener('focus', focus)
    }
  }, [user.user_id, user.department_id])

  function canManage(member) {
    return isAdmin && member.role === 'employee' && member.user_id !== user.user_id
  }

  async function runMutation(action) {
    if (lock.current || loading || loadError || !isAdmin) return
    lock.current = true
    setBusy(true)
    setError('')
    setMessage('')
    try { await action() }
    catch (err) { if (mounted.current) setError(err.message || 'Unable to complete request.') }
    finally {
      lock.current = false
      if (mounted.current) setBusy(false)
    }
  }

  function validName(name) {
    return name.length > 0 && name.length <= 120 && !/[\u0000-\u001F\u007F-\u009F]/.test(name)
  }

  async function registerEmployee(event) {
    event.preventDefault()
    const name = newName.trim()
    if (!validName(name)) { setError('Enter a valid employee name.'); return }
    await runMutation(async () => {
      if (request.current && request.current.name !== name) {
        throw new Error('Retry the previous registration using the same name first.')
      }
      if (!request.current) request.current = { name, id: crypto.randomUUID() }
      await api.registerEmployee(name, request.current.id)
      request.current = null
      if (!mounted.current) return
      setNewName('')
      setShowRegister(false)
      setSearch('')
      setMessage(`${name} registered successfully.`)
      await refresh()
    })
  }

  async function generateCode(member) {
    if (!canManage(member) || !member.is_active) return
    await runMutation(async () => {
      const result = await api.generateActivationCode(member.user_id)
      if (!mounted.current) return
      setCopied(false)
      setActivationModal({ name: member.name, code: result.code, expires_at: result.expires_at })
      setConfirmActivation(null)
      await refresh()
    })
  }

  async function copyActivationCode() {
    if (!activationModal) return
    try {
      await navigator.clipboard.writeText(activationModal.code)
      setCopied(true)
      setError('')
    } catch { setCopied(false); setError('Unable to copy. Please copy manually.') }
  }

  function closeActivationModal() {
    setActivationModal(null)
    setCopied(false)
    setError('')
  }

  function startEdit(member) {
    if (!canManage(member) || !member.is_active) return
    setError('')
    setMessage('')
    setEditing(member)
    setEditName(member.name)
  }

  async function saveEdit(event) {
    event.preventDefault()
    const name = editName.trim()
    if (!validName(name) || !editing || !canManage(editing)) {
      setError('Enter a valid employee name.'); return
    }
    await runMutation(async () => {
      await api.updateEmployeeName(editing.user_id, name)
      if (!mounted.current) return
      setEditing(null)
      setEditName('')
      setMessage('Employee name updated.')
      await refresh()
    })
  }

  async function changeAccountStatus() {
    if (!confirmMember || !canManage(confirmMember)) return
    await runMutation(async () => {
      if (confirmMember.is_active) await api.deactivateEmployee(confirmMember.user_id)
      else await api.reactivateEmployee(confirmMember.user_id)
      if (!mounted.current) return
      setMessage(confirmMember.is_active
        ? `${confirmMember.name} deactivated successfully.`
        : `${confirmMember.name} reactivated. Generate a fresh activation code.`)
      setConfirmMember(null)
      await refresh()
    })
  }

  return (
    <div className="min-h-dvh bg-slate-100 pb-8">

      <AppHeader
        title="Manage members"
        subtitle={`Department administration · ${department}`}
      />

      <div className="max-w-md mx-auto px-4
        pt-4 space-y-4">

        {/* Back to Manage */}
        <Link
          to="/manage"
          className="inline-flex items-center gap-2
            text-sm font-medium text-teal-700"
        >
          <ArrowLeft size={17} />
          Back to Manage
        </Link>

        {/* Department statistics */}
        <div className="bg-white rounded-2xl p-4 shadow-sm">
          <p className="text-xs text-slate-500">
            Total department members
          </p>

          <p className="text-3xl font-bold text-teal-700 mt-1">
            {loading || loadError ? '—' : members.length}
          </p>
        </div>

        {/* Register employee */}
        <button
          type="button"
          disabled={busy || loading || !!loadError}
          onClick={() => {
            if (request.current) setNewName(request.current.name)
            setShowRegister(true)
            setError('')
            setMessage('')
          }}
          className="w-full bg-teal-600 text-white
            rounded-xl py-3.5 flex items-center
            justify-center gap-2 font-semibold
            text-sm shadow-sm"
        >
          <UserPlus size={19} />
          Register employee
        </button>

        {/* Success message */}
        {message && (
          <div
            role="status"
            className="bg-teal-50 border border-teal-200
              rounded-xl p-3 flex items-center gap-2"
          >
            <p className="text-sm text-teal-700 flex-1">
              {message}
            </p>

            <button
              aria-label="Dismiss message"
              onClick={() => setMessage('')}
            >
              <X size={17} className="text-teal-600" />
            </button>
          </div>
        )}

        {/* Error message */}
        {error && (
          <p role="alert" className="bg-red-50
            rounded-xl p-3 text-sm text-red-600">
            {error}
          </p>
        )}

        {loading && <p role="status" className="text-sm text-slate-500">Loading members...</p>}
        {loadError && <div role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{loadError} <button disabled={busy} onClick={refresh} className="underline">Retry</button></div>}
        {/* Search */}
        <div className="relative">

          <Search
            size={19}
            className="absolute left-3 top-1/2
              -translate-y-1/2 text-slate-400"
          />

          <input
            type="search"
            placeholder="Search members..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-xl border
              border-slate-200 bg-white
              pl-10 pr-3 py-3 text-sm"
          />
        </div>

        <div className="flex items-center
          justify-between">

          <h2 className="font-semibold text-slate-800">
            Department members
          </h2>

          <span className="text-xs text-slate-500">
            {filteredMembers.length} members
          </span>
        </div>

        {/* Member cards */}
        <div className="space-y-3">

          {filteredMembers.map((member) => {
            const active = member.is_active === true
            const isMe = member.user_id === user.user_id

            const activation = canManage(member)
              ? { status: !active ? 'inactive' : member.activated ? 'activated' : 'not_activated' }
              : null

            return (
              <div
                key={member.user_id}
                className="bg-white rounded-xl
                  p-4 shadow-sm"
              >
                <div className="flex items-center gap-3">

                  <div className={`w-11 h-11 shrink-0
                    rounded-full flex items-center
                    justify-center text-sm font-semibold ${active
                      ? 'bg-teal-50 text-teal-700'
                      : 'bg-slate-100 text-slate-400'
                    }`}>

                    {getInitials(member.name)}
                  </div>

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

                    <p className="text-xs text-slate-500 mt-1">
                      {member.role === 'admin'
                        ? 'Administrator'
                        : 'Employee'}
                    </p>

                    {activation && (
                      <div className="mt-1.5">
                        <ActivationBadge
                          status={activation.status}
                        />
                      </div>
                    )}
                  </div>
                </div>


                {activation && active && (
                  <div className="mt-3">
                    <button
                      type="button"
                      disabled={busy || loading || !!loadError}
                      onClick={() => {
                        setError('')
                        setConfirmActivation(member)
                      }}
                      className="w-full flex items-center
        justify-center gap-2 rounded-lg
        bg-teal-50 text-teal-700 py-2.5
        text-xs font-semibold
        hover:bg-teal-100 transition-colors"
                    >
                      <KeyRound size={15} />

                      Generate activation code
                    </button>
                  </div>
                )}

                {/* Employee management actions */}
                {canManage(member) && (
                  <div className="flex justify-end
                    gap-4 border-t border-slate-100
                    mt-3 pt-3">

                    <button
                      disabled={!active || busy || loading || !!loadError}
                      onClick={() => startEdit(member)}
                      className="flex items-center gap-1.5
                        text-xs font-semibold text-teal-700"
                    >
                      <Pencil size={15} />
                      Edit name
                    </button>

                    <button
                      disabled={busy || loading || !!loadError}
                      onClick={() => {
                        setError('')
                        setConfirmMember(member)
                      }}
                      className="flex items-center gap-1.5
    text-xs font-semibold text-slate-700"
                    >
                      {active ? <UserMinus size={15} /> : <UserCheck size={15} />}
                      {active ? 'Deactivate' : 'Reactivate'}
                    </button>
                  </div>
                )}

                {member.role === 'admin' && (
                  <p className="text-xs text-slate-400 mt-3">
                    Administrator account
                  </p>
                )}
              </div>
            )
          })}
        </div>

        {/* Empty state */}
        {!loading && !loadError && filteredMembers.length === 0 && (
          <div className="bg-white rounded-2xl
            p-8 text-center shadow-sm">

            <Users
              size={34}
              className="mx-auto text-slate-300 mb-3"
            />

            <p className="font-semibold text-slate-700">
              No matching members
            </p>

            <p className="text-xs text-slate-500 mt-1">
              Try another name.
            </p>
          </div>
        )}

        <p className="text-xs text-slate-400
          text-center leading-relaxed">
          New employees are automatically assigned
          to your department. Administrator accounts
          are managed by the system maintainer.
        </p>

      </div>

      {/* Registration modal */}
      {showRegister && (
        <div className="fixed inset-0 z-50
          bg-slate-900/40 flex items-center
          justify-center p-5">

          <form
            onSubmit={registerEmployee}
            role="dialog"
            aria-modal="true"
            aria-label="Register employee"
            className="w-full max-w-sm bg-white
              rounded-2xl p-5 shadow-xl space-y-4"
          >

            <div className="flex items-center
              justify-between">

              <h2 className="text-lg font-bold text-slate-800">
                Register employee
              </h2>

              <button
                type="button"
                aria-label="Close registration"
                disabled={busy}
                onClick={() => setShowRegister(false)}
              >
                <X size={21} className="text-slate-400" />
              </button>
            </div>

            <div>
              <label
                htmlFor="new-name"
                className="text-xs font-medium text-slate-600"
              >
                Full name
              </label>

              <input
                id="new-name"
                value={newName}
                readOnly={busy || !!request.current}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Enter employee's name"
                required
                maxLength={120}
                autoFocus
                className={`${INPUT_STYLE} mt-1`}
              />
            </div>

            <div>
              <p className="text-xs font-medium text-slate-600">
                Department
              </p>

              <div className="bg-slate-100 rounded-xl
                px-3 py-3 text-sm text-slate-600 mt-1">
                {department}
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-slate-600">
                Account role
              </p>

              <div className="bg-slate-100 rounded-xl
                px-3 py-3 text-sm text-slate-600 mt-1">
                Employee
              </div>
            </div>

            <p className="text-xs text-slate-400">
              Department and role are assigned automatically.
              Generate an activation code after registering
              the employee.
            </p>

            {error && (
              <p role="alert" className="text-xs text-red-600">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={busy || loading || !!loadError || !newName.trim()}
              className="w-full bg-teal-600 text-white
                rounded-xl py-3 text-sm font-semibold
                disabled:opacity-50"
            >
              Register employee
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => setShowRegister(false)}
              className="w-full border border-slate-200
                rounded-xl py-3 text-sm text-slate-600"
            >
              Cancel
            </button>
          </form>
        </div>
      )}

      {/* Edit name modal */}
      {editing && (
        <div className="fixed inset-0 z-50
          bg-slate-900/40 flex items-center
          justify-center p-5">

          <form
            onSubmit={saveEdit}
            role="dialog"
            aria-modal="true"
            aria-label="Edit employee name"
            className="w-full max-w-sm bg-white
              rounded-2xl p-5 shadow-xl space-y-4"
          >
            <h2 className="text-lg font-bold text-slate-800">
              Edit employee name
            </h2>

            <input
              aria-label="Employee name"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              required
              maxLength={120}
              autoFocus
              className={INPUT_STYLE}
            />

            {error && (
              <p role="alert" className="text-xs text-red-600">
                {error}
              </p>
            )}

            <div className="grid grid-cols-2 gap-3">

              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setEditing(null)
                  setError('')
                }}
                className="border border-slate-200
                  rounded-xl py-3 text-sm text-slate-600"
              >
                Cancel
              </button>

              <button
                type="submit"
                disabled={busy || loading || !!loadError || !editName.trim()}
                className="bg-teal-600 text-white
                  rounded-xl py-3 text-sm font-semibold
                  disabled:opacity-50"
              >
                Save changes
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Activation code confirmation */}
      {confirmActivation && (
        <div className="fixed inset-0 z-50
    bg-slate-900/40 flex items-center
    justify-center p-5">

          <div
            role="dialog"
            aria-modal="true"
            aria-label="Generate new activation code"
            className="w-full max-w-sm bg-white
        rounded-2xl p-5 shadow-xl space-y-4"
          >

            <div className="w-12 h-12 rounded-full
        bg-teal-50 flex items-center justify-center">

              <KeyRound
                size={24}
                className="text-teal-700"
              />
            </div>

            <h2 className="text-lg font-bold text-slate-800">
              Generate new activation code?
            </h2>

            <p className="text-sm text-slate-600 leading-relaxed">
              Generate a new activation code for
              {' '}<strong>{confirmActivation.name}</strong>?
            </p>

            <div className="bg-amber-50 rounded-xl p-3">
              <p className="text-xs text-amber-700 leading-relaxed">
                Any previous activation code will become
                invalid. The new code will be valid for
                24 hours. Existing attendance records
                will not be affected.
              </p>
            </div>

            {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
            <div className="grid grid-cols-2 gap-3">

              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmActivation(null)}
                className="border border-slate-200
            rounded-xl py-3 text-sm font-semibold
            text-slate-600"
              >
                Cancel
              </button>

              <button
                type="button"
                disabled={busy || loading || !!loadError}
                onClick={() => generateCode(confirmActivation)}
                className="bg-teal-600 text-white
            rounded-xl py-3 text-sm font-semibold"
              >
                Generate
              </button>

            </div>
          </div>
        </div>
      )}

      {/* Generated activation code modal */}
      {activationModal && (
        <div className="fixed inset-0 z-50
    bg-slate-900/40 flex items-center
    justify-center p-5">

          <div
            role="dialog"
            aria-modal="true"
            aria-label="Activation code"
            className="w-full max-w-sm bg-white
        rounded-2xl p-5 shadow-xl space-y-4"
          >

            <div className="flex items-center justify-between">

              <h2 className="text-lg font-bold text-slate-800">
                Activation code
              </h2>

              <button
                type="button"
                aria-label="Close activation code"
                onClick={closeActivationModal}
              >
                <X size={21} className="text-slate-400" />
              </button>

            </div>

            <div>
              <p className="text-xs text-slate-500">
                Employee
              </p>

              <p className="text-sm font-semibold
          text-slate-800 mt-1">
                {activationModal.name}
              </p>
            </div>

            <div className="bg-teal-50 border
        border-teal-100 rounded-2xl p-5 text-center">

              <p className="text-xs font-medium text-teal-700">
                Single-use activation code
              </p>

              <p className="text-4xl font-bold
          tracking-[0.15em] text-teal-700
          my-3 select-all">
                {activationModal.code}
              </p>

              <div className="flex items-center
          justify-center gap-1.5 text-xs text-teal-700">

                <Clock size={14} />
                Valid for 24 hours

              </div>
            </div>

            <div className="bg-slate-50 rounded-xl p-3">

              <p className="text-xs text-slate-500">
                Expires on
              </p>

              <p className="text-sm font-medium
          text-slate-700 mt-1">

                {new Date(
                  activationModal.expires_at
                ).toLocaleString('en-MY', {
                  timeZone: 'Asia/Kuala_Lumpur',
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                  hour: 'numeric',
                  minute: '2-digit',
                  hour12: true,
                })}

              </p>
            </div>

            <button
              type="button"
              onClick={copyActivationCode}
              className="w-full bg-teal-600 text-white
          rounded-xl py-3 flex items-center
          justify-center gap-2 text-sm font-semibold"
            >

              {copied
                ? <Check size={18} />
                : <Copy size={18} />}

              {copied ? 'Code copied' : 'Copy activation code'}

            </button>

            <p className="text-xs text-slate-500
        leading-relaxed text-center">

              Share this code privately with the employee.
              The code will not be displayed again after
              closing this window.

            </p>

            {error && (
              <p role="alert"
                className="text-xs text-red-600 text-center">
                {error}
              </p>
            )}

            <button
              type="button"
              onClick={closeActivationModal}
              className="w-full border border-slate-200
          rounded-xl py-3 text-sm font-semibold
          text-slate-600"
            >
              Done
            </button>

          </div>
        </div>
      )}

      {/* Remove member confirmation */}
      {confirmMember && (
        <div className="fixed inset-0 z-50
    bg-slate-900/40 flex items-center
    justify-center p-5">

          <div
            role="dialog"
            aria-modal="true"
            aria-label="Change account status"
            className="w-full max-w-sm bg-white
        rounded-2xl p-5 shadow-xl space-y-4"
          >

            <h2 className="text-lg font-bold text-slate-800">
              {confirmMember.is_active ? 'Deactivate member?' : 'Reactivate member?'}
            </h2>

            <p className="text-sm text-slate-600 leading-relaxed">
              Are you sure you want to {confirmMember.is_active ? 'deactivate' : 'reactivate'}
              {' '}{confirmMember.name}{' '}
              in this department?
            </p>

            <div className="bg-slate-100 rounded-xl p-3">
              <p className="text-xs text-slate-600 leading-relaxed">
                {confirmMember.is_active ? 'Access will be revoked and previous attendance retained.' : 'Previous attendance will be retained. Generate a fresh activation code after reactivation.'}
              </p>
            </div>

            {error && (
              <p role="alert" className="text-xs text-red-600">
                {error}
              </p>
            )}

            <div className="grid grid-cols-2 gap-3">

              <button
                disabled={busy}
                onClick={() => {
                  setConfirmMember(null)
                  setError('')
                }}
                className="border border-slate-200
            rounded-xl py-3 text-sm
            font-semibold text-slate-600"
              >
                Cancel
              </button>

              <button
                disabled={busy || loading || !!loadError}
                onClick={changeAccountStatus}
                className="bg-red-600 text-white
            rounded-xl py-3 text-sm font-semibold"
              >
                {confirmMember.is_active ? 'Deactivate' : 'Reactivate'}
              </button>

            </div>
          </div>
        </div>
      )}


    </div>
  )
}
