import { useEffect, useMemo, useState } from 'react'
import {
  CalendarDays,
  Send,
  CheckCircle,
  AlertCircle,
  Hourglass,
  XCircle,
  PlaneTakeoff
} from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import {
  fetchHolidays,
  fetchLeaveRequests,
  submitLeaveRequest,
  LEAVE_TYPE_LABELS,
  HOLIDAY_TYPE_LABELS
} from '../utils/attendanceDays'

function StatusBadge({ status }) {
  if (status === 'approved') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200">
        <CheckCircle className="w-3 h-3" /> Approved
      </span>
    )
  }
  if (status === 'rejected') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold text-rose-800 bg-rose-50 border border-rose-200">
        <XCircle className="w-3 h-3" /> Rejected
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-200">
      <Hourglass className="w-3 h-3" /> Pending
    </span>
  )
}

export function LeaveRequestPanel() {
  const { profile } = useAuth()
  const [leaves, setLeaves] = useState([])
  const [holidays, setHolidays] = useState([])
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [message, setMessage] = useState({ type: '', text: '' })

  const [form, setForm] = useState({
    leaveType: 'vacation',
    startDate: '',
    endDate: '',
    reason: ''
  })

  useEffect(() => {
    if (!profile?.id) return
    let cancelled = false
    ;(async () => {
      const [myLeaves, holidayList] = await Promise.all([
        fetchLeaveRequests(profile.id),
        fetchHolidays()
      ])
      if (cancelled) return
      setLeaves(myLeaves)
      setHolidays(holidayList)
      setLoading(false)
    })()
    return () => { cancelled = true }
  }, [profile?.id])

  const loadData = async () => {
    const myLeaves = await fetchLeaveRequests(profile.id)
    setLeaves(myLeaves)
  }

  const upcomingHolidays = useMemo(() => {
    const todayKey = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' })
    return holidays
      .filter(h => String(h.holiday_date).slice(0, 10) >= todayKey)
      .slice(0, 5)
  }, [holidays])

  const handleSubmit = async (e) => {
    e.preventDefault()
    setMessage({ type: '', text: '' })

    if (!form.startDate || !form.endDate) {
      setMessage({ type: 'error', text: 'Please choose the start and end dates of your leave.' })
      return
    }
    if (form.endDate < form.startDate) {
      setMessage({ type: 'error', text: 'End date cannot be before the start date.' })
      return
    }
    if (!form.reason.trim()) {
      setMessage({ type: 'error', text: 'Please provide a short reason for your leave.' })
      return
    }

    setSubmitting(true)
    try {
      const { error } = await submitLeaveRequest({
        userId: profile.id,
        userName: profile.full_name,
        leaveType: form.leaveType,
        startDate: form.startDate,
        endDate: form.endDate,
        reason: form.reason.trim()
      })
      if (error) throw error
      setMessage({ type: 'success', text: 'Leave request submitted! An admin will review and approve it.' })
      setForm({ leaveType: 'vacation', startDate: '', endDate: '', reason: '' })
      await loadData()
    } catch (err) {
      console.error('Leave request failed:', err)
      setMessage({
        type: 'error',
        text: 'Failed to submit leave request: ' +
          (err?.message || 'make sure update_holidays_leaves_corrections.sql was run in Supabase.')
      })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-5 sm:p-6">
      <h2 className="text-lg sm:text-xl font-bold text-gray-900 mb-1.5 flex items-center gap-2">
        <PlaneTakeoff className="w-5 h-5 text-primary-600" />
        Leaves & Holidays
      </h2>
      <p className="text-xs sm:text-sm text-gray-500 mb-5">
        File leave requests for admin approval. Approved leave days and declared holidays are automatically excluded from your absence count and shown on your calendar.
      </p>

      {message.text && (
        <div className={`flex items-center gap-2.5 p-3 rounded-md text-xs sm:text-sm font-semibold mb-4 ${
          message.type === 'success'
            ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
            : 'bg-rose-50 border border-rose-200 text-rose-800'
        }`}>
          {message.type === 'success'
            ? <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
            : <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />}
          <span>{message.text}</span>
        </div>
      )}

      {/* File leave form */}
      {profile?.status === 'approved' && (
        <form onSubmit={handleSubmit} className="space-y-4 pb-5 mb-5 border-b border-gray-100">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">Leave Type</label>
              <select
                value={form.leaveType}
                onChange={(e) => setForm(prev => ({ ...prev, leaveType: e.target.value }))}
                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-500 focus:border-transparent text-sm"
              >
                {Object.entries(LEAVE_TYPE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">Start Date</label>
              <input
                type="date"
                value={form.startDate}
                onChange={(e) => setForm(prev => ({ ...prev, startDate: e.target.value }))}
                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-500 focus:border-transparent text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">End Date</label>
              <input
                type="date"
                value={form.endDate}
                onChange={(e) => setForm(prev => ({ ...prev, endDate: e.target.value }))}
                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-500 focus:border-transparent text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1.5">Reason</label>
            <textarea
              value={form.reason}
              onChange={(e) => setForm(prev => ({ ...prev, reason: e.target.value }))}
              rows={2}
              className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-500 focus:border-transparent text-sm"
              placeholder="e.g. Medical check-up in Surigao City"
            />
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 bg-primary-600 text-white px-5 py-2.5 rounded-md font-bold text-xs sm:text-sm hover:bg-primary-700 transition-colors disabled:opacity-50 tracking-wide shadow-sm"
          >
            <Send className="w-4 h-4" />
            {submitting ? 'SUBMITTING...' : 'SUBMIT LEAVE REQUEST'}
          </button>
        </form>
      )}

      {/* My leave requests */}
      <div className="mb-5">
        <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">My Leave Requests</p>
        {loading ? (
          <div className="h-14 bg-gray-100 rounded-md animate-pulse" />
        ) : leaves.length === 0 ? (
          <p className="text-xs text-gray-500">No leave requests filed yet.</p>
        ) : (
          <div className="space-y-2">
            {leaves.slice(0, 6).map((leave) => (
              <div key={leave.id} className="flex items-center justify-between gap-3 border border-gray-200 rounded-md px-3 py-2">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-gray-900">
                    {LEAVE_TYPE_LABELS[leave.leave_type] || 'Leave'}
                    <span className="text-gray-500 font-medium"> · {String(leave.start_date).slice(0, 10)} → {String(leave.end_date).slice(0, 10)}</span>
                  </p>
                  {leave.reason && (
                    <p className="text-[11px] text-gray-500 truncate">{leave.reason}</p>
                  )}
                </div>
                <StatusBadge status={leave.status} />
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Upcoming holidays */}
      <div>
        <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2 flex items-center gap-1.5">
          <CalendarDays className="w-3.5 h-3.5 text-primary-600" /> Upcoming Holidays
        </p>
        {upcomingHolidays.length === 0 ? (
          <p className="text-xs text-gray-500">
            No upcoming holidays declared yet{holidays.length === 0 ? ' (an admin can add them under Leaves, Holidays & Corrections)' : ''}.
          </p>
        ) : (
          <div className="space-y-1.5">
            {upcomingHolidays.map((h) => (
              <div key={h.id} className="flex items-center justify-between gap-3 text-xs">
                <span className="font-semibold text-gray-900 truncate">{h.name}</span>
                <span className="text-gray-500 font-medium whitespace-nowrap">
                  {String(h.holiday_date).slice(0, 10)} · {HOLIDAY_TYPE_LABELS[h.holiday_type] || h.holiday_type}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
