import { AlertCircle, CheckCircle, XCircle } from 'lucide-react'

/**
 * Shared in-app confirmation dialog used across admin pages.
 * Replaces browser window.confirm() popups with site-styled UI.
 *
 * request: { title, message, confirmLabel, tone: 'success'|'danger', onConfirm }
 */
export function ConfirmDialog({ request, onClose }) {
  if (!request) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 animate-fade-in">
      <div className="bg-white rounded-xl shadow-2xl border border-gray-200 w-full max-w-md overflow-hidden">
        <div className={`px-5 py-4 flex items-center gap-2.5 ${
          request.tone === 'danger'
            ? 'bg-rose-600 text-white'
            : 'bg-emerald-600 text-white'
        }`}>
          {request.tone === 'danger'
            ? <AlertCircle className="w-5 h-5" />
            : <CheckCircle className="w-5 h-5" />}
          <h3 className="text-base font-bold tracking-tight">{request.title}</h3>
        </div>
        <div className="p-5 space-y-5">
          <p className="text-sm text-gray-700 leading-relaxed">{request.message}</p>
          <div className="flex justify-end gap-2">
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-md border border-gray-300 text-gray-700 text-xs font-bold hover:bg-gray-50 transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={async () => {
                const action = request.onConfirm
                onClose()
                await action()
              }}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-md text-white text-xs font-bold transition-colors ${
                request.tone === 'danger'
                  ? 'bg-rose-600 hover:bg-rose-700'
                  : 'bg-emerald-600 hover:bg-emerald-700'
              }`}
            >
              {request.tone === 'danger'
                ? <XCircle className="w-3.5 h-3.5" />
                : <CheckCircle className="w-3.5 h-3.5" />}
              {request.confirmLabel || 'Confirm'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
