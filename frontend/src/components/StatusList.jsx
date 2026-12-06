
const WORK_STATUSES = ['WIO', 'WOO', 'WFH']

const STATUS_LABELS = {
  WIO: 'Working in Office',
  WOO: 'Working Out of Office',
  WFH: 'Working from Home',
  Mix: 'Different AM and PM arrangements',
  'On Leave': 'Annual, emergency or other leave',
  MC: 'Medical Leave',
}

// One selectable row per status.
export function StatusRow({ status, selected, onSelect }) {
  const circle = selected
    ? 'border-teal-600 bg-teal-600'
    : 'border-slate-300 bg-white'

  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={() => onSelect(status)}
      className={`w-full min-h-[44px] flex items-center gap-3 rounded-xl px-4 py-3 text-left transition ${
        selected ? 'bg-teal-50 ring-1 ring-teal-500' : 'bg-white'
      }`}
    >
      <span
        className={`w-5 h-5 shrink-0 rounded-full border-2 flex items-center justify-center ${circle}`}
      >
        {selected && (
          <span className="w-2 h-2 bg-white rounded-full" />
        )}
      </span>

      <span className="text-sm font-bold text-slate-800 w-20 shrink-0">
        {status}
      </span>

      <span className="text-sm text-slate-500 flex-1 min-w-0">
        {STATUS_LABELS[status]}
      </span>
    </button>
  )
}

// Full list of six attendance statuses.
// Mix triggers AM/PM selection.
// On Leave triggers leave-type selection.
export default function StatusList({ selected, onSelect }) {
  return (
    <div className="space-y-2">
      {WORK_STATUSES.concat('Mix', 'On Leave', 'MC').map((s) => (
        <StatusRow
          key={s}
          status={s}
          selected={selected === s}
          onSelect={onSelect}
        />
      ))}
    </div>
  )
}
