export function PageHeader({ title, subtitle, actions, className = '' }) {
  return (
    <div className={`flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-slate-200 ${className}`}>
      <div className="min-w-0">
        <h1 className="ui-page-title">{title}</h1>
        {subtitle && <p className="ui-page-subtitle">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
    </div>
  )
}

const STAT_ACCENT = {
  primary: 'bg-primary-50 text-primary-700 border-primary-100',
  success: 'bg-emerald-50 text-emerald-700 border-emerald-100',
  warning: 'bg-amber-50 text-amber-700 border-amber-100',
  danger: 'bg-rose-50 text-rose-700 border-rose-100',
  neutral: 'bg-slate-100 text-slate-700 border-slate-200',
}

export function StatCard({ label, value, icon: Icon, tone = 'primary', hint, className = '' }) {
  return (
    <div className={`ui-card px-4 py-3 flex items-center justify-between gap-3 ${className}`}>
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 truncate">{label}</p>
        <p className="text-xl sm:text-2xl font-bold text-slate-900 tabular-nums leading-tight mt-0.5">{value}</p>
        {hint && <p className="text-[11px] text-slate-500 mt-0.5 truncate">{hint}</p>}
      </div>
      {Icon && (
        <div className={`w-9 h-9 rounded-control border flex items-center justify-center shrink-0 ${STAT_ACCENT[tone] || STAT_ACCENT.primary}`}>
          <Icon className="w-4 h-4" />
        </div>
      )}
    </div>
  )
}
