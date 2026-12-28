const TONE_CLASSES = {
  primary: 'bg-primary-50 border-primary-200 text-primary-700',
  success: 'bg-emerald-50 border-emerald-200 text-emerald-800',
  warning: 'bg-amber-50 border-amber-200 text-amber-800',
  danger: 'bg-rose-50 border-rose-200 text-rose-800',
  info: 'bg-sky-50 border-sky-200 text-sky-800',
  neutral: 'bg-slate-100 border-slate-200 text-slate-700',
  // Distinct attendance/calendar semantic roles
  present: 'bg-emerald-50 border-emerald-200 text-emerald-800',
  completed: 'bg-emerald-50 border-emerald-200 text-emerald-800',
  approved: 'bg-emerald-50 border-emerald-200 text-emerald-800',
  late: 'bg-amber-50 border-amber-200 text-amber-800',
  pending: 'bg-amber-50 border-amber-200 text-amber-800',
  'in-progress': 'bg-primary-50 border-primary-200 text-primary-700',
  incomplete: 'bg-amber-50 border-amber-200 text-amber-800',
  absent: 'bg-rose-50 border-rose-200 text-rose-800',
  rejected: 'bg-rose-50 border-rose-200 text-rose-800',
  leave: 'bg-teal-50 border-teal-200 text-teal-800',
  holiday: 'bg-indigo-50 border-indigo-200 text-indigo-800',
  night: 'bg-indigo-50 border-indigo-200 text-indigo-800',
}

export function StatusBadge({ status = 'neutral', icon: Icon, className = '', children }) {
  const tone = TONE_CLASSES[String(status).toLowerCase()] || TONE_CLASSES.neutral
  return (
    <span className={`ui-badge ${tone} ${className}`}>
      {Icon && <Icon className="w-3 h-3 shrink-0" />}
      {children}
    </span>
  )
}
