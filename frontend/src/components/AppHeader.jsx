
import { useState } from 'react'

export default function AppHeader({ title, subtitle }) {
  return (
    <header
      className="bg-teal-700 text-white px-4 pb-5 sticky top-0 z-10"
      style={{
        paddingTop: 'calc(2rem + env(safe-area-inset-top, 0px))',
      }}
    >
      <div className="max-w-md mx-auto">
        <p className="text-xs uppercase tracking-[0.3em] text-teal-300">
          hadir.
        </p>

        <h1 className="text-2xl font-bold mt-1">
          {title}
        </h1>

        {subtitle && (
          <p className="text-sm text-teal-100 mt-0.5">
            {subtitle}
          </p>
        )}
      </div>
    </header>
  )
}

export function Toast({ message }) {
  if (!message) return null

  return (
    <div
      className="fixed left-1/2 -translate-x-1/2 bg-slate-900 text-white text-sm px-4 py-2 rounded-full shadow-lg z-50 whitespace-nowrap"
      style={{
        bottom: 'calc(5rem + env(safe-area-inset-bottom, 0px))',
      }}
    >
      {message}
    </div>
  )
}

export function useToast() {
  const [message, setMessage] = useState('')

  const show = (msg) => {
    setMessage(msg)
    setTimeout(() => setMessage(''), 2500)
  }

  return { message, show }
}
