
import { useState } from 'react'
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
} from 'lucide-react'

import { useAuth } from '../lib/auth'
import * as api from '../lib/api'
import AppHeader from '../components/AppHeader'

const INPUT_STYLE =
  'w-full rounded-xl border border-slate-200 ' +
  'px-3 py-3 text-sm outline-none focus:border-teal-500'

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

export default function Team() {
  const { department, user, isAdmin } = useAuth()

  const [members, setMembers] = useState(
  () => api.getUsers(department).filter(
    (member) => member.active !== false
  )
)

  const [search, setSearch] = useState('')

  const [showRegister, setShowRegister] = useState(false)
  const [newName, setNewName] = useState('')

  const [editing, setEditing] = useState(null)
  const [editName, setEditName] = useState('')

  const [confirmMember, setConfirmMember] = useState(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const filteredMembers = members
  .filter((member) =>
    member.name
      .toLowerCase()
      .includes(search.trim().toLowerCase())
  )
  .sort((a, b) => {
    if (a.role !== b.role) {
      return a.role === 'admin' ? -1 : 1
    }

    return a.name.localeCompare(b.name)
  })

  function refresh() {
  setMembers(
    api.getUsers(department).filter(
      (member) => member.active !== false
    )
  )
}

  function canManage(member) {
    return (
      isAdmin &&
      member.department === department &&
      member.role === 'employee' &&
      member.user_id !== user.user_id
    )
  }

  function registerEmployee(event) {
    event.preventDefault()

    setError('')
    setMessage('')

    const name = newName.trim()

    if (!name) {
      setError('Please enter the employee name.')
      return
    }

    if (!isAdmin || !department) {
      setError('You cannot register employees.')
      return
    }

    try {
      // Temporary compatibility with the existing mock API.
      // This is not a real email address or activation code.
      const mockEmail =
        `member-${crypto.randomUUID()}@hadir.invalid`

      api.addMember({
        name,
        email: mockEmail,
        role: 'employee',
        department,
      })

      refresh()
      setNewName('')
      setShowRegister(false)
      setSearch('')
      setMessage(`${name} registered successfully.`)

    } catch (err) {
      setError(err.message || 'Registration failed.')
    }
  }

  function startEdit(member) {
    if (!canManage(member)) return

    setError('')
    setMessage('')
    setEditing(member)
    setEditName(member.name)
  }

  function saveEdit(event) {
    event.preventDefault()

    const name = editName.trim()

    if (!name) {
      setError('Employee name cannot be empty.')
      return
    }

    if (!editing || !canManage(editing)) return

    try {
      api.updateMember(editing.user_id, {
        name,
      })

      refresh()
      setEditing(null)
      setEditName('')
      setError('')
      setMessage('Employee name updated.')

    } catch (err) {
      setError(err.message || 'Update failed.')
    }
  }

function changeAccountStatus() {
  if (!confirmMember || !canManage(confirmMember)) {
    return
  }

  try {
    api.deactivateMember(confirmMember.user_id)

    refresh()

    setMessage(
      `${confirmMember.name} removed successfully.`
    )

    setConfirmMember(null)
    setError('')

  } catch (err) {
    setError(err.message || 'Unable to remove member.')
  }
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
    {members.length}
  </p>
</div>

        {/* Register employee */}
        <button
          type="button"
          onClick={() => {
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
            const active = member.active !== false
            const isMe = member.user_id === user.user_id

            return (
              <div
                key={member.user_id}
                className="bg-white rounded-xl
                  p-4 shadow-sm"
              >
                <div className="flex items-center gap-3">

                  <div className={`w-11 h-11 shrink-0
                    rounded-full flex items-center
                    justify-center text-sm font-semibold ${
                      active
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
                   </div>
</div>



                {/* Employee management actions */}
                {canManage(member) && (
                  <div className="flex justify-end
                    gap-4 border-t border-slate-100
                    mt-3 pt-3">

                    <button
                      onClick={() => startEdit(member)}
                      className="flex items-center gap-1.5
                        text-xs font-semibold text-teal-700"
                    >
                      <Pencil size={15} />
                      Edit name
                    </button>

                    <button
  onClick={() => {
    setError('')
    setConfirmMember(member)
  }}
  className="flex items-center gap-1.5
    text-xs font-semibold text-red-600"
>
  <UserMinus size={15} />
  Remove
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
        {filteredMembers.length === 0 && (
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
              Try another name or account status.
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
              Account activation will be available after
              authentication integration.
            </p>

            {error && (
              <p role="alert" className="text-xs text-red-600">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={!newName.trim()}
              className="w-full bg-teal-600 text-white
                rounded-xl py-3 text-sm font-semibold
                disabled:opacity-50"
            >
              Register employee
            </button>

            <button
              type="button"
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
                disabled={!editName.trim()}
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

    
{/* Remove member confirmation */}
{confirmMember && (
  <div className="fixed inset-0 z-50
    bg-slate-900/40 flex items-center
    justify-center p-5">

    <div
      role="dialog"
      aria-modal="true"
      aria-label="Remove member"
      className="w-full max-w-sm bg-white
        rounded-2xl p-5 shadow-xl space-y-4"
    >

      <h2 className="text-lg font-bold text-slate-800">
        Remove member?
      </h2>

      <p className="text-sm text-slate-600 leading-relaxed">
        Are you sure you want to remove
        {' '}{confirmMember.name}{' '}
        from this department?
      </p>

      <div className="bg-slate-100 rounded-xl p-3">
        <p className="text-xs text-slate-600 leading-relaxed">
          This member will no longer appear in the
          department's active attendance list.
          Previous attendance records will be retained.
        </p>
      </div>

      {error && (
        <p role="alert" className="text-xs text-red-600">
          {error}
        </p>
      )}

      <div className="grid grid-cols-2 gap-3">

        <button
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
          onClick={changeAccountStatus}
          className="bg-red-600 text-white
            rounded-xl py-3 text-sm font-semibold"
        >
          Remove member
        </button>

      </div>
    </div>
  </div>
)}


    </div>
  )
}
