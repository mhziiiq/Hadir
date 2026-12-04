import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useAuth } from '../lib/auth'

const EMPLOYEE_TABS = [
  { to: '/', label: 'Home', icon: '🏠' },
  { to: '/history', label: 'History', icon: '🗓' },
  { to: '/profile', label: 'Profile', icon: '👤' },
]

const ADMIN_TABS = [
  { to: '/', label: 'Home', icon: '🏠' },
  { to: '/team', label: 'Team', icon: '👥' },
  { to: '/history', label: 'History', icon: '🗓' },
  { to: '/settings', label: 'Settings', icon: '⚙️' },
]

export default function NavBar() {
  const { user, isAdmin, signOut } = useAuth()
  const navigate = useNavigate()
  const tabs = isAdmin ? ADMIN_TABS : EMPLOYEE_TABS

  return (
    <div className="min-h-dvh flex flex-col">
      <Outlet />
      <nav className="fixed bottom-0 inset-x-0 bg-white border-t border-slate-200 z-20">
        <div className="max-w-md mx-auto flex">
          {tabs.map((t) => (
            <NavLink
              key={t.to}
              to={t.to}
              end={t.to === '/'}
              className={({ isActive }) =>
                `flex-1 py-2.5 text-center text-xs font-medium ${
                  isActive ? 'text-teal-700' : 'text-slate-400'
                }`
              }
            >
              <span className="block text-lg leading-tight">{t.icon}</span>
              {t.label}
            </NavLink>
          ))}
          <button
            onClick={() => {
              signOut()
              navigate('/login')
            }}
            className="flex-1 py-2.5 text-center text-xs font-medium text-slate-400"
          >
            <span className="block text-lg leading-tight">👋</span>
            Sign out
          </button>
        </div>
      </nav>
      <div className="h-16" />
      <p className="sr-only">Signed in as {user?.email}</p>
    </div>
  )
}
