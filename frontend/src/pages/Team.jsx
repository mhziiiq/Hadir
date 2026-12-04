import { useState } from 'react'
import { useAuth } from '../lib/auth'
import * as api from '../lib/api'
import AppHeader, { Toast, useToast } from '../components/AppHeader'

export default function Team() {
  const { department, user } = useAuth()
  const [members, setMembers] = useState(() => api.getUsers(department))
  const [query, setQuery] = useState('')
  const [editingId, setEditingId] = useState(null)
  const [editName, setEditName] = useState('')
  const [editRole, setEditRole] = useState('employee')
  const [newName, setNewName] = useState('')
  const [newEmail, setNewEmail] = useState('')
  const { message, show } = useToast()

  const refresh = () => setMembers(api.getUsers(department))

  const filtered = members.filter(
    (m) =>
      m.name.toLowerCase().includes(query.toLowerCase()) ||
      m.email.toLowerCase().includes(query.toLowerCase())
  )

  const addMember = (e) => {
    e.preventDefault()
    try {
      api.addMember({ name: newName, email: newEmail, role: 'employee', department })
      refresh()
      setNewName('')
      setNewEmail('')
      show('Employee registered ✅')
    } catch (err) {
      show(err.message)
    }
  }

  const startEdit = (m) => {
    setEditingId(m.user_id)
    setEditName(m.name)
    setEditRole(m.role)
  }

  const saveEdit = () => {
    api.updateMember(editingId, { name: editName, role: editRole })
    setEditingId(null)
    refresh()
    show('Member updated ✅')
  }

  const deactivate = (m) => {
    if (m.user_id === user.user_id) {
      show('You cannot deactivate your own account.')
      return
    }
    api.deactivateMember(m.user_id)
    refresh()
    show(`${m.name} deactivated`)
  }

  return (
    <div className="min-h-dvh bg-slate-100 pb-8">
      <AppHeader
        title="Manage team"
        subtitle={`${members.filter((m) => m.active !== false).length} active members · ${department}`}
      />
      <div className="max-w-md mx-auto px-4">
        <div className="mt-4 bg-white rounded-2xl p-4 shadow-sm">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name or email"
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
          />
          <ul className="divide-y divide-slate-100 mt-2">
            {filtered.map((m) => (
              <li key={m.user_id} className="py-3">
                {editingId === m.user_id ? (
                  <div className="space-y-2">
                    <input
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                    />
                    <div className="flex gap-2">
                      <select
                        value={editRole}
                        onChange={(e) => setEditRole(e.target.value)}
                        className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
                      >
                        <option value="employee">Employee</option>
                        <option value="admin">Admin</option>
                      </select>
                      <button
                        onClick={saveEdit}
                        className="bg-teal-600 text-white rounded-xl px-4 text-sm font-semibold"
                      >
                        Save
                      </button>
                      <button
                        onClick={() => setEditingId(null)}
                        className="text-slate-500 text-sm px-2"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-medium">{m.name}</p>
                      <p className="text-xs text-slate-400">
                        {m.role === 'admin' ? 'Admin' : 'Employee'} ·{' '}
                        {m.active === false ? 'Inactive' : 'Active'} · {m.email}
                      </p>
                    </div>
                    <div className="flex gap-1">
                      <button
                        onClick={() => startEdit(m)}
                        className="text-teal-700 text-sm font-semibold px-2"
                      >
                        Edit
                      </button>
                      {m.active !== false && (
                        <button
                          onClick={() => deactivate(m)}
                          className="text-slate-400 text-sm px-2"
                          aria-label={`Deactivate ${m.name}`}
                        >
                          ×
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </li>
            ))}
            {filtered.length === 0 && (
              <li className="py-6 text-center text-sm text-slate-400">No matches.</li>
            )}
          </ul>
        </div>

        <p className="text-xs text-slate-400 mt-3 px-1">
          Department is assigned automatically — no department selector, no self-registration.
        </p>

        <form onSubmit={addMember} className="mt-3 bg-white rounded-2xl p-4 shadow-sm space-y-2">
          <p className="text-sm font-semibold text-slate-700">+ Add employee</p>
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            required
            placeholder="Full name"
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
          />
          <input
            type="email"
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
            required
            placeholder="email@company.com"
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
          />
          <button
            type="submit"
            className="w-full bg-teal-600 text-white font-semibold rounded-xl py-2.5 active:scale-95 transition"
          >
            Register employee
          </button>
        </form>
        <Toast message={message} />
      </div>
    </div>
  )
}
