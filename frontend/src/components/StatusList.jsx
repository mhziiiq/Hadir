import { STATUS_LABELS, WORK_STATUSES } from '../lib/api'

// One selectable row per status, matching the UI concept list layout.
export function StatusRow({ status, selected, onSelect }) {
  const circle = selected
    ? 'border-teal-600 bg-teal-600'
    : 'border-slate-300 bg-white'
  return (
    <button
      type="button"
      onClick={() => onSelect(status)}
      className={`w-full flex items-center gap-3 rounded-xl px-4 py-3 text-left transition ${
        selected ? 'bg-teal-50 ring-1 ring-teal-500' : 'bg-white'
      }`}
    >
      <span className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${circle}`}>
        {selected && <span className="w-2 h-2 bg-white rounded-full" />}
      </span>
      <span className="text-sm font-bold text-slate-800 w-20">{status}</span>
      <span className="text-sm text-slate-500 flex-1">
        {STATUS_LABELS[status]}
        {status === 'MC' && <span className="text-xs text-slate-400"> (upload optional)</span>}
      </span>
    </button>
  )
}

// Full list of six statuses; Mix and On Leave trigger conditional inputs (handled by parent).
export default function StatusList({ selected, onSelect }) {
  return (
    <div className="space-y-2">
      {WORK_STATUSES.concat('Mix', 'On Leave', 'MC').map((s) => (
        <StatusRow key={s} status={s} selected={selected === s} onSelect={onSelect} />
      ))}
    </div>
  )
}
