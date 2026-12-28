import { useEffect } from 'react'
import { X } from 'lucide-react'

const SIZE_CLASSES = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-lg',
  xl: 'max-w-2xl',
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  icon: Icon,
  headerTone = 'default',
  size = 'md',
  footer,
  children,
}) {
  useEffect(() => {
    if (!open || !onClose) return
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  if (!open) return null

  const headerToneClasses = {
    default: 'bg-slate-50 border-b border-slate-200 text-slate-900',
    primary: 'bg-primary-700 text-white border-b border-primary-800',
    success: 'bg-emerald-700 text-white border-b border-emerald-800',
    danger: 'bg-rose-700 text-white border-b border-rose-800',
  }
  const isSolid = headerTone !== 'default'

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px] animate-fade-in"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget && onClose) onClose()
      }}
    >
      <div
        className={`bg-white rounded-panel shadow-modal border border-slate-200 w-full ${SIZE_CLASSES[size] || SIZE_CLASSES.md} max-h-[90vh] flex flex-col overflow-hidden`}
      >
        {(title || onClose) && (
          <div className={`px-5 py-3.5 flex items-center justify-between gap-3 shrink-0 ${headerToneClasses[headerTone] || headerToneClasses.default}`}>
            <div className="flex items-center gap-2.5 min-w-0">
              {Icon && (
                <Icon className={`w-5 h-5 shrink-0 ${isSolid ? 'text-white' : 'text-primary-600'}`} />
              )}
              <div className="min-w-0">
                {title && <h3 className="text-sm sm:text-base font-semibold tracking-tight truncate">{title}</h3>}
                {subtitle && (
                  <p className={`text-xs truncate ${isSolid ? 'text-white/85' : 'text-slate-500'}`}>
                    {subtitle}
                  </p>
                )}
              </div>
            </div>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className={`p-1 rounded-control transition-colors shrink-0 ${
                  isSolid ? 'text-white/90 hover:bg-white/15' : 'text-slate-500 hover:bg-slate-200/70 hover:text-slate-800'
                }`}
                aria-label="Close dialog"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        )}

        <div className="p-5 overflow-y-auto flex-1">{children}</div>

        {footer && (
          <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  )
}
