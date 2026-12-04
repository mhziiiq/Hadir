export default function Header({ title, subtitle, right }) {
  return (
    <header className="bg-teal-700 text-white px-4 pt-6 pb-5 sticky top-0 z-10 shadow-md">
      <div className="max-w-md mx-auto flex items-start justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-widest text-teal-200">Hadir</p>
          <h1 className="text-xl font-bold">{title}</h1>
          {subtitle && <p className="text-sm text-teal-100 mt-0.5">{subtitle}</p>}
        </div>
        {right && <div className="flex items-center gap-2">{right}</div>}
      </div>
    </header>
  )
}
