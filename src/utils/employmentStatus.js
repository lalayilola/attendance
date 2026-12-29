export const EMPLOYMENT_STATUS_OPTIONS = [
  'Permanent',
  'Casual',
  'Job Order',
  'Contract of Service',
  'Co-terminus',
]

export const CONTRACT_EMPLOYMENT_STATUSES = [
  'Casual',
  'Job Order',
  'Contract of Service',
]

export function isContractEmploymentStatus(status) {
  return CONTRACT_EMPLOYMENT_STATUSES.includes(status)
}

export function getEmploymentStatusBadgeClass(status) {
  switch (status) {
    case 'Permanent':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200'
    case 'Casual':
      return 'bg-sky-50 text-sky-800 border-sky-200'
    case 'Job Order':
      return 'bg-amber-50 text-amber-800 border-amber-200'
    case 'Contract of Service':
      return 'bg-indigo-50 text-indigo-800 border-indigo-200'
    case 'Co-terminus':
      return 'bg-slate-100 text-slate-700 border-slate-300'
    default:
      return 'bg-slate-50 text-slate-500 border-slate-200'
  }
}

export function formatContractEndDate(dateStr) {
  if (!dateStr) return ''
  const raw = String(dateStr).slice(0, 10)
  const d = new Date(`${raw}T00:00:00+08:00`)
  if (Number.isNaN(d.getTime())) return raw
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'Asia/Manila',
  })
}

export function getContractStatusInfo(dateStr) {
  if (!dateStr) return null
  const raw = String(dateStr).slice(0, 10)
  const todayKey = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' })
  const endMs = new Date(`${raw}T00:00:00+08:00`).getTime()
  const todayMs = new Date(`${todayKey}T00:00:00+08:00`).getTime()
  if (Number.isNaN(endMs)) return null

  const daysLeft = Math.round((endMs - todayMs) / (1000 * 60 * 60 * 24))
  const label = formatContractEndDate(raw)

  if (daysLeft < 0) {
    return { state: 'expired', daysLeft, label, className: 'text-rose-700 font-semibold' }
  }
  if (daysLeft <= 30) {
    return { state: 'expiring', daysLeft, label, className: 'text-amber-700 font-semibold' }
  }
  return { state: 'active', daysLeft, label, className: 'text-slate-500' }
}
