import { Inbox } from 'lucide-react'

export function LoadingState({ message = 'Loading records...', fullPage = false }) {
  return (
    <div
      className={`flex flex-col items-center justify-center text-slate-500 ${
        fullPage ? 'min-h-screen bg-slate-50' : 'py-12 px-4'
      }`}
    >
      <div className="w-8 h-8 rounded-full border-2 border-slate-200 border-t-primary-600 animate-spin" />
      <p className="mt-3 text-xs sm:text-sm font-medium text-slate-600">{message}</p>
    </div>
  )
}

export function EmptyState({ icon: Icon = Inbox, title = 'No records found', description, action }) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-10 px-4">
      <div className="w-11 h-11 rounded-panel bg-slate-100 border border-slate-200 text-slate-400 flex items-center justify-center mb-3">
        <Icon className="w-5 h-5" />
      </div>
      <p className="text-sm font-semibold text-slate-800">{title}</p>
      {description && <p className="text-xs text-slate-500 mt-1 max-w-sm leading-relaxed">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}
