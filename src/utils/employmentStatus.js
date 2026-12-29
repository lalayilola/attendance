export const EMPLOYMENT_STATUS_OPTIONS = [
  'Permanent',
  'Casual',
  'Job Order',
  'Contract of Service',
  'Co-terminus',
]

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
