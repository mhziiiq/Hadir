import { useState } from 'react'

const COLORS = {
  WFO: 'bg-teal-600 border-teal-600',
  WFH: 'bg-blue-600 border-blue-600',
  Leave: 'bg-amber-500 border-amber-500',
  Other: 'bg-slate-600 border-slate-600',
}

export default function StatusCard({ status, selected, onSelect }) {
  const base =
    'flex-1 rounded-2xl border-2 px-2 py-4 text-center font-semibold transition-all active:scale-95'
  const style = selected
    ? `${COLORS[status] || 'bg-slate-600 border-slate-600'} text-white shadow-lg`
    : 'bg-white border-slate-200 text-slate-600'
  return (
    <button type="button" className={`${base} ${style}`} onClick={() => onSelect(status)}>
      {status}
    </button>
  )
}

export function Toast({ message }) {
  if (!message) return null
  return (
    <div className="fixed bottom-6 left-1/2 -translate-x-1/2 bg-slate-900 text-white text-sm px-4 py-2 rounded-full shadow-lg z-50">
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
