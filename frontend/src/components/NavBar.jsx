
import { useEffect } from 'react'
import {
  NavLink,
  Outlet,
  useLocation,
} from 'react-router-dom'
import { useAuth } from '../lib/auth'
import {
  House,
  Users,
  History,
  UserRound,
  Settings,
} from 'lucide-react'

const SHARED_TABS = [
  { to: '/', label: 'Home', icon: House },
  { to: '/team', label: 'Team', icon: Users },
  { to: '/history', label: 'History', icon: History },
  { to: '/profile', label: 'Profile', icon: UserRound },
]

const ADMIN_TABS = [
  ...SHARED_TABS,
  { to: '/manage', label: 'Manage', icon: Settings },
]

export default function NavBar() {
  const { isAdmin, user } = useAuth()
  const { pathname } = useLocation()

  const tabs = isAdmin ? ADMIN_TABS : SHARED_TABS

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])

  return (
    <div className="min-h-dvh flex flex-col">

      <main
        key={user.user_id}
        className="flex-1 pb-[calc(5rem+env(safe-area-inset-bottom))]"
      >
        <Outlet />
      </main>

      <nav
        aria-label="Main navigation"
        className="fixed bottom-0 inset-x-0
          bg-white border-t border-slate-200
          z-20 pb-[env(safe-area-inset-bottom)]"
      >
        <div className="max-w-md mx-auto flex">

          {tabs.map((tab) => {
            const Icon = tab.icon

            return (
              <NavLink
                key={tab.to}
                to={tab.to}
                end={tab.to === '/'}
                className={({ isActive }) =>
                  `bottom-nav-link flex-1 flex flex-col
                  items-center justify-center gap-1 py-3
                  text-[11px] font-medium transition-colors
                  min-h-[60px] ${
                    isActive
                      ? 'text-teal-600'
                      : 'text-slate-500 hover:text-slate-600'
                  }`
                }
              >
                <Icon size={22} strokeWidth={1.8} />

                {tab.label}
              </NavLink>
            )
          })}

        </div>
      </nav>

    </div>
  )
}
