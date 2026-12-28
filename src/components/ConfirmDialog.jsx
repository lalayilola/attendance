import { AlertCircle, CheckCircle, XCircle } from 'lucide-react'
import { Modal, Button } from './ui'

/**
 * Shared in-app confirmation dialog used across admin pages.
 * Replaces browser window.confirm() popups with unified portal UI.
 *
 * request: { title, message, confirmLabel, tone: 'success'|'danger', onConfirm }
 */
export function ConfirmDialog({ request, onClose }) {
  if (!request) return null

  const isDanger = request.tone === 'danger'

  return (
    <Modal
      open={Boolean(request)}
      onClose={onClose}
      title={request.title}
      icon={isDanger ? AlertCircle : CheckCircle}
      headerTone={isDanger ? 'danger' : 'success'}
      size="md"
      footer={
        <>
          <Button variant="secondary" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant={isDanger ? 'danger' : 'success'}
            size="sm"
            onClick={async () => {
              const action = request.onConfirm
              onClose()
              await action()
            }}
          >
            {isDanger ? <XCircle className="w-3.5 h-3.5" /> : <CheckCircle className="w-3.5 h-3.5" />}
            {request.confirmLabel || 'Confirm'}
          </Button>
        </>
      }
    >
      <p className="text-sm text-slate-700 leading-relaxed">{request.message}</p>
    </Modal>
  )
}
