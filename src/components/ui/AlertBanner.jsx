import { AlertCircle, CheckCircle, Info, AlertTriangle, X } from 'lucide-react'

const ALERT_STYLES = {
  success: {
    wrap: 'bg-emerald-50 border-emerald-200 text-emerald-800',
    icon: CheckCircle,
    iconColor: 'text-emerald-600',
  },
  error: {
    wrap: 'bg-rose-50 border-rose-200 text-rose-800',
    icon: AlertCircle,
    iconColor: 'text-rose-600',
  },
  danger: {
    wrap: 'bg-rose-50 border-rose-200 text-rose-800',
    icon: AlertCircle,
    iconColor: 'text-rose-600',
  },
  warning: {
    wrap: 'bg-amber-50 border-amber-200 text-amber-900',
    icon: AlertTriangle,
    iconColor: 'text-amber-600',
  },
  info: {
    wrap: 'bg-primary-50 border-primary-200 text-primary-900',
    icon: Info,
    iconColor: 'text-primary-600',
  },
}

export function AlertBanner({ type = 'info', title, children, onDismiss, className = '' }) {
  const style = ALERT_STYLES[type] || ALERT_STYLES.info
  const Icon = style.icon
  return (
    <div
      role={type === 'error' || type === 'danger' ? 'alert' : 'status'}
      className={`flex items-start gap-2.5 px-3.5 py-2.5 rounded-control border text-xs sm:text-sm ${style.wrap} ${className}`}
    >
      <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${style.iconColor}`} />
      <div className="flex-1 min-w-0">
        {title && <p className="font-semibold leading-snug">{title}</p>}
        {children && <div className={`${title ? 'mt-0.5' : ''} font-medium leading-relaxed`}>{children}</div>}
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="p-0.5 rounded hover:bg-black/5 transition-colors shrink-0"
          aria-label="Dismiss notification"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  )
}
