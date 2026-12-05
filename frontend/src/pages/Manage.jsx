
import { Link } from 'react-router-dom'
import {
  UsersRound,
  Settings,
  ChevronRight,
} from 'lucide-react'
import AppHeader from '../components/AppHeader'

export default function Manage() {
  const items = [
    {
      title: 'Manage members',
      description: 'Register and manage department members',
      icon: UsersRound,
      to: '/manage/members',
    },
    {
      title: 'Department settings',
      description: 'Configure reminders and working days',
      icon: Settings,
      to: '/manage/settings',
    },
  ]

  return (
    <div className="min-h-dvh bg-slate-100 pb-8">
      <AppHeader
        title="Manage"
        subtitle="Department administration"
      />

      <div className="max-w-md mx-auto px-4 mt-4 space-y-3">
        {items.map((item) => {
          const Icon = item.icon

          return (
            <Link
              key={item.to}
              to={item.to}
              className="flex items-center gap-4 bg-white
              rounded-2xl p-4 shadow-sm
              active:scale-[0.98] transition"
            >
              <div className="w-12 h-12 shrink-0 rounded-xl
                bg-teal-50 text-teal-600 flex
                items-center justify-center">
                <Icon size={24} />
              </div>

              <div className="flex-1">
                <p className="font-semibold text-slate-800">
                  {item.title}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  {item.description}
                </p>
              </div>

              <ChevronRight
                size={18}
                className="text-slate-400"
              />
            </Link>
          )
        })}
      </div>
    </div>
  )
}
