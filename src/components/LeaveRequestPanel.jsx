import { useEffect, useMemo, useState } from 'react'
import {
  CalendarDays,
  Send,
  CheckCircle,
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
import {
  Card,
  CardHeader,
  CardBody,
  FormField,
  Input,
  Select,
  Textarea,
  Button,
  AlertBanner,
  StatusBadge,
  LoadingState,
} from './ui'

function LeaveStatusBadge({ status }) {
  if (status === 'approved') {
    return (
      <StatusBadge status="approved" icon={CheckCircle}>
        Approved
      </StatusBadge>
    )
  }
  if (status === 'rejected') {
    return (
      <StatusBadge status="rejected" icon={XCircle}>
        Rejected
      </StatusBadge>
    )
  }
  return (
    <StatusBadge status="pending" icon={Hourglass}>
      Pending
    </StatusBadge>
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
    <Card>
      <CardHeader
        title="Leaves & Holidays"
        subtitle="Approved leaves and declared holidays are excluded from absence counts"
        icon={PlaneTakeoff}
      />
      <CardBody className="space-y-5">
        {message.text && (
          <AlertBanner
            type={message.type === 'success' ? 'success' : 'error'}
            onDismiss={() => setMessage({ type: '', text: '' })}
          >
            {message.text}
          </AlertBanner>
        )}

        {/* File leave form */}
        {profile?.status === 'approved' && (
          <form onSubmit={handleSubmit} className="space-y-4 pb-5 border-b border-slate-200">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <FormField label="Leave Type" htmlFor="leave-type">
                <Select
                  id="leave-type"
                  value={form.leaveType}
                  onChange={(e) => setForm(prev => ({ ...prev, leaveType: e.target.value }))}
                >
                  {Object.entries(LEAVE_TYPE_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </Select>
              </FormField>

              <FormField label="Start Date" htmlFor="leave-start" required>
                <Input
                  id="leave-start"
                  type="date"
                  value={form.startDate}
                  onChange={(e) => setForm(prev => ({ ...prev, startDate: e.target.value }))}
                />
              </FormField>

              <FormField label="End Date" htmlFor="leave-end" required>
                <Input
                  id="leave-end"
                  type="date"
                  value={form.endDate}
                  onChange={(e) => setForm(prev => ({ ...prev, endDate: e.target.value }))}
                />
              </FormField>
            </div>

            <FormField label="Reason" htmlFor="leave-reason" required>
              <Textarea
                id="leave-reason"
                value={form.reason}
                onChange={(e) => setForm(prev => ({ ...prev, reason: e.target.value }))}
                rows={2}
                placeholder="e.g. Medical check-up in Surigao City"
              />
            </FormField>

            <div className="flex justify-end">
              <Button type="submit" variant="primary" disabled={submitting}>
                <Send className="w-3.5 h-3.5" />
                {submitting ? 'Submitting...' : 'Submit Leave Request'}
              </Button>
            </div>
          </form>
        )}

        {/* My leave requests */}
        <div>
          <p className="text-xs font-semibold text-slate-600 uppercase tracking-wider mb-2.5">
            My Leave Requests
          </p>
          {loading ? (
            <LoadingState message="Loading leave requests..." />
          ) : leaves.length === 0 ? (
            <p className="text-xs text-slate-500">No leave requests filed yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-control overflow-hidden">
              {leaves.slice(0, 6).map((leave) => (
                <div key={leave.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-white">
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-semibold text-slate-900">
                      {LEAVE_TYPE_LABELS[leave.leave_type] || 'Leave'}
                      <span className="text-slate-500 font-normal tabular-nums">
                        {' '}· {String(leave.start_date).slice(0, 10)} → {String(leave.end_date).slice(0, 10)}
                      </span>
                    </p>
                    {leave.reason && (
                      <p className="text-xs text-slate-500 truncate mt-0.5">{leave.reason}</p>
                    )}
                  </div>
                  <LeaveStatusBadge status={leave.status} />
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Upcoming holidays */}
        <div>
          <p className="text-xs font-semibold text-slate-600 uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
            <CalendarDays className="w-3.5 h-3.5 text-primary-600" /> Upcoming Holidays
          </p>
          {upcomingHolidays.length === 0 ? (
            <p className="text-xs text-slate-500">
              No upcoming holidays declared yet
              {holidays.length === 0 ? ' (an admin can add them under Operations → Holidays)' : ''}.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-control overflow-hidden">
              {upcomingHolidays.map((h) => (
                <div key={h.id} className="flex items-center justify-between gap-3 px-3.5 py-2 bg-white text-xs">
                  <span className="font-semibold text-slate-900 truncate">{h.name}</span>
                  <span className="text-slate-500 font-medium whitespace-nowrap tabular-nums">
                    {String(h.holiday_date).slice(0, 10)} · {HOLIDAY_TYPE_LABELS[h.holiday_type] || h.holiday_type}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </CardBody>
    </Card>
  )
}
