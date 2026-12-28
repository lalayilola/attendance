import { useEffect, useMemo, useState, useCallback } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { supabase } from '../lib/supabase'
import { ConfirmDialog } from '../components/ConfirmDialog'
import {
  PlaneTakeoff,
  CalendarPlus,
  FileEdit,
  KeyRound,
  CheckCircle,
  XCircle,
  Hourglass,
  Trash2,
  Plus,
  Shield,
  AlertCircle,
  RefreshCw,
  User as UserIcon
} from 'lucide-react'
import {
  fetchAllLeaveRequests,
  fetchHolidays,
  fetchAttendanceCorrections,
  decideLeaveRequest,
  decideAttendanceCorrection,
  LEAVE_TYPE_LABELS,
  HOLIDAY_TYPE_LABELS
} from '../utils/attendanceDays'
import { getManilaDateKey } from '../utils/scheduleUtils'

const TABS = [
  { key: 'leaves', label: 'Leave Requests', icon: PlaneTakeoff },
  { key: 'corrections', label: 'Corrections', icon: FileEdit },
  { key: 'pins', label: 'Scan PINs', icon: KeyRound },
  { key: 'holidays', label: 'Holidays', icon: CalendarPlus }
]

function fmtDateTime(ts) {
  if (!ts) return '--'
  return new Date(ts).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Manila'
  })
}

export function AdminOperations() {
  const { profile } = useAuth()
  const [tab, setTab] = useState('leaves')

  const [leaves, setLeaves] = useState([])
  const [corrections, setCorrections] = useState([])
  const [holidays, setHolidays] = useState([])
  const [profiles, setProfiles] = useState([])
  const [recordsById, setRecordsById] = useState({})
  const [nameById, setNameById] = useState({})
  const [confirmReq, setConfirmReq] = useState(null)
  const [pendingPins, setPendingPins] = useState([])
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState({ type: '', text: '' })

  // Holiday form state
  const [holidayForm, setHolidayForm] = useState({ name: '', date: '', type: 'regular' })
  const [savingHoliday, setSavingHoliday] = useState(false)

  const isAdmin = profile?.role === 'admin'

  const loadAll = async () => {
    setLoading(true)
    try {
      const [leaveList, correctionList, holidayList, profileList] = await Promise.all([
        fetchAllLeaveRequests(),
        fetchAttendanceCorrections(),
        fetchHolidays(),
        supabase.from('profiles').select('id, full_name, department, position, role').then(({ data }) => data || [])
      ])
      setLeaves(leaveList)
      setCorrections(correctionList)
      setHolidays(holidayList)
      setProfiles(profileList)

      // Resolve requester names even when the profiles table read is
      // restricted/RLS-guarded: first rely on the user_name snapshot stored on
      // each request row, then fall back to the admin-only name RPC for any
      // user ids missing from the profiles fetch.
      const knownIds = new Set(profileList.map(p => p.id))
      const neededIds = new Set(
        [
          ...leaveList.map(l => l.user_id),
          ...correctionList.map(c => c.user_id)
        ].filter(id => !knownIds.has(id))
      )
      if (neededIds.size > 0) {
        try {
          const { data: rpcRows } = await supabase.rpc('get_staff_directory_names')
          const extra = {}
          ;(rpcRows || []).forEach(r => { extra[r.id] = r.full_name })
          setNameById(prev => ({ ...prev, ...extra }))
        } catch (err) {
          console.warn('Staff name RPC unavailable (re-run the migration):', err?.message || err)
        }
      }

      // Fetch the attendance rows referenced by pending corrections so admins
      // can compare current vs requested times before deciding.
      const pendingIds = correctionList
        .filter(c => c.status === 'pending')
        .map(c => c.record_id)
      if (pendingIds.length > 0) {
        const { data: recs } = await supabase
          .from('attendance_records')
          .select('id, time_in, time_out, session_type')
          .in('id', pendingIds)
        const map = {}
        ;(recs || []).forEach(r => { map[r.id] = r })
        setRecordsById(map)
      } else {
        setRecordsById({})
      }
    } catch (err) {
      console.error('Failed to load operations data:', err)
      setNotice({
        type: 'error',
        text: 'Failed to load data. Make sure update_holidays_leaves_corrections.sql was run in Supabase.'
      })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (isAdmin) loadAll()
  }, [isAdmin])

  // ---------------- Live pending scan PINs ----------------
  const fetchPendingPins = useCallback(async () => {
    if (!isAdmin) return
    try {
      const { data, error } = await supabase
        .from('pending_pin_verifications')
        .select('id, user_id, user_name, department, action, pin_code, scanned_at, location_name, status')
        .eq('status', 'pending')
        .order('created_at', { ascending: false })
        .limit(20)
      if (!error) setPendingPins(data || [])
    } catch {
      // ignore transient errors
    }
  }, [isAdmin])

  useEffect(() => {
    if (!isAdmin) return
    fetchPendingPins()
    const timer = setInterval(fetchPendingPins, 4000)
    const handlePinUpdated = () => fetchPendingPins()
    window.addEventListener('pin-verification-updated', handlePinUpdated)
    const channel = supabase
      .channel('ops_pending_pins')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'pending_pin_verifications' },
        () => fetchPendingPins()
      )
      .subscribe()
    return () => {
      clearInterval(timer)
      window.removeEventListener('pin-verification-updated', handlePinUpdated)
      supabase.removeChannel(channel)
    }
  }, [isAdmin, fetchPendingPins])

  const handleDismissPin = (pin) => {
    setConfirmReq({
      title: 'Dismiss PIN Verification',
      message: `Expire the pending ${pin.action} PIN (${pin.pin_code}) for ${pin.user_name || 'this staff member'}? Their Dashboard prompt will clear and they will be notified to scan again.`,
      confirmLabel: 'Expire PIN',
      tone: 'danger',
      onConfirm: async () => {
        const { error } = await supabase
          .from('pending_pin_verifications')
          .update({ status: 'expired' })
          .eq('id', pin.id)
        if (error) {
          flash('Failed to dismiss PIN: ' + error.message, 'error')
          return
        }
        setPendingPins(prev => prev.filter(p => p.id !== pin.id))
        window.dispatchEvent(new CustomEvent('pin-verification-updated'))
        flash('PIN expired — the staff member was notified to scan again.')
      }
    })
  }

  const profileMap = useMemo(
    () => new Map(profiles.map(p => [p.id, p])),
    [profiles]
  )

  // Requester name resolution order: snapshot on the request row →
  // RPC-provided directory names → profiles fetch → fallback label.
  const displayName = (row) =>
    (row?.user_name && String(row.user_name).trim()) ||
    nameById[row?.user_id] ||
    profileMap.get(row?.user_id)?.full_name ||
    'Unknown Staff'

  const flash = (text, type = 'success') => {
    setNotice({ type, text })
    setTimeout(() => setNotice({ type: '', text: '' }), 5000)
  }

  // ---------------- Leave decisions ----------------
  const handleLeaveDecision = (leave, approve) => {
    setConfirmReq({
      title: approve ? 'Approve Leave Request' : 'Reject Leave Request',
      message: `${approve ? 'Approve' : 'Reject'} the ${LEAVE_TYPE_LABELS[leave.leave_type] || 'leave'} request of ${displayName(leave)} (${String(leave.start_date).slice(0, 10)} → ${String(leave.end_date).slice(0, 10)})?`,
      confirmLabel: approve ? 'Approve' : 'Reject',
      tone: approve ? 'success' : 'danger',
      onConfirm: async () => {
        const { error } = await decideLeaveRequest(leave.id, approve, profile?.id)
        if (error) {
          flash('Failed to update leave request: ' + error.message, 'error')
          return
        }
        setLeaves(prev => prev.map(l => l.id === leave.id ? { ...l, status: approve ? 'approved' : 'rejected' } : l))
        flash(`Leave request ${approve ? 'approved' : 'rejected'}. The affected days now count as excused (not absent) for that employee.`)
      }
    })
  }

  // ---------------- Correction decisions ----------------
  const handleCorrectionDecision = (correction, approve) => {
    const hasRecord = Boolean(correction.record_id)
    const target = hasRecord
      ? `the attendance record of ${displayName(correction)}`
      : `a new ${correction.session_type ? correction.session_type.toLowerCase() : ''} session for ${displayName(correction)} on ${correction.date_key ? String(correction.date_key).slice(0, 10) : 'the requested date'} (no original scan)`
    setConfirmReq({
      title: approve ? 'Apply Correction' : 'Reject Correction',
      message: `${approve ? 'APPLY' : 'REJECT'} this correction for ${target}?`,
      confirmLabel: approve ? 'Apply Correction' : 'Reject',
      tone: approve ? 'success' : 'danger',
      onConfirm: async () => {
        const { data, error } = await decideAttendanceCorrection(correction.id, approve)
        if (error || !data?.success) {
          flash('Failed: ' + (error?.message || data?.error || 'unknown error'), 'error')
          return
        }
        flash(approve
          ? 'Correction applied — attendance record updated and audit snapshot saved.'
          : 'Correction request rejected.')
        await loadAll()
      }
    })
  }

  // ---------------- Holidays CRUD ----------------
  const handleAddHoliday = async (e) => {
    e.preventDefault()
    if (!holidayForm.name.trim() || !holidayForm.date) {
      flash('Provide both a holiday name and date.', 'error')
      return
    }
    setSavingHoliday(true)
    try {
      const { error } = await supabase.from('holidays').insert({
        name: holidayForm.name.trim(),
        holiday_date: holidayForm.date,
        holiday_type: holidayForm.type
      })
      if (error) {
        if (String(error.message).includes('duplicate key')) {
          flash('A holiday already exists on that date.', 'error')
        } else {
          throw error
        }
      } else {
        setHolidayForm({ name: '', date: '', type: 'regular' })
        setHolidays(await fetchHolidays())
        flash('Holiday declared. It will be excluded from absence counts for all staff.')
      }
    } catch (err) {
      console.error('Add holiday failed:', err)
      flash('Failed to add holiday: ' + (err?.message || 'unknown error'), 'error')
    } finally {
      setSavingHoliday(false)
    }
  }

  const handleDeleteHoliday = (holiday) => {
    setConfirmReq({
      title: 'Remove Holiday',
      message: `Remove the holiday "${holiday.name}" (${String(holiday.holiday_date).slice(0, 10)})? It will start counting as a regular working day for absence statistics.`,
      confirmLabel: 'Remove Holiday',
      tone: 'danger',
      onConfirm: async () => {
        const { error } = await supabase.from('holidays').delete().eq('id', holiday.id)
        if (error) {
          flash('Failed to delete holiday: ' + error.message, 'error')
          return
        }
        setHolidays(prev => prev.filter(h => h.id !== holiday.id))
        flash('Holiday removed.')
      }
    })
  }

  const pendingLeaves = leaves.filter(l => l.status === 'pending')
  const decidedLeaves = leaves.filter(l => l.status !== 'pending')
  const pendingCorrections = corrections.filter(c => c.status === 'pending')
  const decidedCorrections = corrections.filter(c => c.status !== 'pending')

  if (!isAdmin) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <Shield className="w-12 h-12 text-gray-300 mb-3" />
        <p className="font-bold text-gray-700">Administrator access only</p>
      </div>
    )
  }

  return (
    <div className="space-y-4 sm:space-y-5 animate-fade-in">
      {/* Header */}
      <div className="bg-gradient-to-r from-teal-600 to-emerald-700 rounded-lg px-4 py-3 sm:px-5 sm:py-3.5 text-white shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-white/20 uppercase tracking-wider">
              <Shield size={11} /> Administrator Portal
            </span>
            <h1 className="text-lg sm:text-xl lg:text-2xl font-bold tracking-tight leading-snug mt-1">
              Leaves, Holidays & Corrections
            </h1>
            <p className="text-teal-100 text-xs mt-0.5">
              Approve excused absences, declare non-working days, and review staff time corrections with a full audit trail
            </p>
            <div className="flex flex-wrap gap-1.5 mt-2">
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${
                pendingLeaves.length > 0
                  ? 'bg-amber-100 text-amber-800 border-amber-300'
                  : 'bg-white/15 text-white border-white/25'
              }`}>
                {pendingLeaves.length} leave request{pendingLeaves.length !== 1 ? 's' : ''} pending
              </span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${
                pendingCorrections.length > 0
                  ? 'bg-amber-100 text-amber-800 border-amber-300'
                  : 'bg-white/15 text-white border-white/25'
              }`}>
                {pendingCorrections.length} correction{pendingCorrections.length !== 1 ? 's' : ''} pending
              </span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${
                pendingPins.length > 0
                  ? 'bg-amber-100 text-amber-800 border-amber-300'
                  : 'bg-white/15 text-white border-white/25'
              }`}>
                {pendingPins.length} scan PIN{pendingPins.length !== 1 ? 's' : ''} pending
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-white/15 text-white border border-white/25">
                {holidays.length} holiday{holidays.length !== 1 ? 's' : ''} declared
              </span>
            </div>
          </div>
          <button
            onClick={loadAll}
            disabled={loading}
            className="self-start md:self-auto inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/20 hover:bg-white/30 text-white text-xs font-bold transition-colors disabled:opacity-50"
            title="Reload data"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {notice.text && (
        <div className={`flex items-center gap-2 p-3 rounded-md text-xs font-semibold ${
          notice.type === 'error'
            ? 'bg-rose-50 border border-rose-200 text-rose-800'
            : 'bg-emerald-50 border border-emerald-200 text-emerald-800'
        }`}>
          {notice.type === 'error'
            ? <AlertCircle className="w-4 h-4 shrink-0" />
            : <CheckCircle className="w-4 h-4 shrink-0" />}
          <span>{notice.text}</span>
        </div>
      )}

      {/* Tabs */}
      <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-2 flex flex-wrap gap-1.5">
        {TABS.map((t) => {
          const Icon = t.icon
          const count =
            t.key === 'leaves' ? pendingLeaves.length
            : t.key === 'corrections' ? pendingCorrections.length
            : t.key === 'pins' ? pendingPins.length
            : holidays.length
          return (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`flex-1 min-w-[140px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md text-xs sm:text-sm font-bold transition-colors border ${
                tab === t.key
                  ? 'bg-primary-50 text-primary-700 border-primary-200'
                  : 'text-gray-600 border-transparent hover:bg-gray-50'
              }`}
            >
              <Icon className="w-4 h-4" />
              {t.label}
              <span className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold ${
                count > 0 && t.key !== 'holidays'
                  ? 'bg-amber-100 text-amber-800'
                  : 'bg-gray-100 text-gray-600'
              }`}>
                {count}
              </span>
            </button>
          )
        })}
      </div>

      {loading ? (
        <div className="space-y-3">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="h-16 bg-gray-100 rounded-md animate-pulse" />
          ))}
        </div>
      ) : (
        <>
          {/* ============ LEAVES TAB ============ */}
          {tab === 'leaves' && (
            <div className="space-y-4">
              <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-5 sm:p-6">
                <h2 className="text-base sm:text-lg font-bold text-gray-900 mb-1 flex items-center gap-2">
                  <Hourglass className="w-4.5 h-4.5 text-amber-600" /> Pending Leave Requests
                </h2>
                <p className="text-xs text-gray-500 mb-4">
                  Approved leave days stop counting as absences for that employee across dashboards and stats.
                </p>
                {pendingLeaves.length === 0 ? (
                  <p className="text-xs text-gray-500">No pending leave requests.</p>
                ) : (
                  <div className="space-y-2.5">
                    {pendingLeaves.map((leave) => (
                      <div key={leave.id} className="border border-amber-200 bg-amber-50/40 rounded-md p-3.5">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-gray-900 flex items-center gap-1.5">
                              <UserIcon className="w-3.5 h-3.5 text-primary-600 shrink-0" />
                              {displayName(leave)}
                            </p>
                            <p className="text-xs text-gray-600 font-semibold mt-0.5">
                              {LEAVE_TYPE_LABELS[leave.leave_type] || leave.leave_type}
                              {' · '}{String(leave.start_date).slice(0, 10)} → {String(leave.end_date).slice(0, 10)}
                            </p>
                            {leave.reason && (
                              <p className="text-[11px] text-gray-500 mt-1">Reason: {leave.reason}</p>
                            )}
                            <p className="text-[10px] text-gray-400 mt-1">Filed {fmtDateTime(leave.created_at)}</p>
                          </div>
                          <div className="flex gap-2 shrink-0">
                            <button
                              onClick={() => handleLeaveDecision(leave, true)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors"
                            >
                              <CheckCircle className="w-3.5 h-3.5" /> Approve
                            </button>
                            <button
                              onClick={() => handleLeaveDecision(leave, false)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-colors"
                            >
                              <XCircle className="w-3.5 h-3.5" /> Reject
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-5 sm:p-6">
                <h2 className="text-base sm:text-lg font-bold text-gray-900 mb-3">Decision History</h2>
                {decidedLeaves.length === 0 ? (
                  <p className="text-xs text-gray-500">No decided leave requests yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-xs sm:text-sm">
                      <thead>
                        <tr className="bg-gray-100 text-gray-700">
                          <th className="py-2 px-3 text-left font-bold">Staff</th>
                          <th className="py-2 px-3 text-left font-bold">Leave</th>
                          <th className="py-2 px-3 text-center font-bold">Dates</th>
                          <th className="py-2 px-3 text-center font-bold">Status</th>
                          <th className="py-2 px-3 text-center font-bold">Decided</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {decidedLeaves.map((leave) => (
                          <tr key={leave.id} className="hover:bg-gray-50">
                            <td className="py-2 px-3 font-semibold">{displayName(leave)}</td>
                            <td className="py-2 px-3">{LEAVE_TYPE_LABELS[leave.leave_type] || leave.leave_type}</td>
                            <td className="py-2 px-3 text-center text-gray-600">
                              {String(leave.start_date).slice(0, 10)} → {String(leave.end_date).slice(0, 10)}
                            </td>
                            <td className="py-2 px-3 text-center">
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                                leave.status === 'approved'
                                  ? 'text-emerald-800 bg-emerald-50 border-emerald-200'
                                  : 'text-rose-800 bg-rose-50 border-rose-200'
                              }`}>
                                {leave.status.toUpperCase()}
                              </span>
                            </td>
                            <td className="py-2 px-3 text-center text-gray-500">{fmtDateTime(leave.decided_at)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ============ CORRECTIONS TAB ============ */}
          {tab === 'corrections' && (
            <div className="space-y-4">
              <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-5 sm:p-6">
                <h2 className="text-base sm:text-lg font-bold text-gray-900 mb-1 flex items-center gap-2">
                  <FileEdit className="w-4.5 h-4.5 text-blue-600" /> Pending Correction Requests
                </h2>
                <p className="text-xs text-gray-500 mb-4">
                  Approving applies the new times to the attendance record, flags it as corrected, and keeps a snapshot of the original values for audit.
                </p>
                {pendingCorrections.length === 0 ? (
                  <p className="text-xs text-gray-500">No pending correction requests.</p>
                ) : (
                  <div className="space-y-2.5">
                    {pendingCorrections.map((c) => {
                      const rec = recordsById[c.record_id]
                      return (
                        <div key={c.id} className="border border-blue-200 bg-blue-50/40 rounded-md p-3.5">
                          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-gray-900">{displayName(c)}</p>
                              <p className="text-[11px] text-gray-400">
                                Session {rec?.session_type || c.session_type || '—'} ·{' '}
                                {rec
                                  ? `Record date ${getManilaDateKey(rec.time_in)}`
                                  : c.date_key
                                    ? `No scan on ${String(c.date_key).slice(0, 10)} — approving creates this session`
                                    : 'No original scan'}
                              </p>
                              <div className="grid grid-cols-2 gap-2 mt-2 text-xs">
                                <div className="border border-gray-200 rounded px-2 py-1.5 bg-white">
                                  <p className="text-[10px] font-bold text-gray-400 uppercase">Current Time In</p>
                                  <p className="font-semibold text-gray-900">{fmtDateTime(rec?.time_in)}</p>
                                </div>
                                <div className="border border-gray-200 rounded px-2 py-1.5 bg-white">
                                  <p className="text-[10px] font-bold text-gray-400 uppercase">Current Time Out</p>
                                  <p className="font-semibold text-gray-900">{fmtDateTime(rec?.time_out)}</p>
                                </div>
                                <div className="border border-blue-200 rounded px-2 py-1.5 bg-white">
                                  <p className="text-[10px] font-bold text-blue-400 uppercase">Requested Time In</p>
                                  <p className="font-semibold text-blue-900">{fmtDateTime(c.requested_time_in)}</p>
                                </div>
                                <div className="border border-blue-200 rounded px-2 py-1.5 bg-white">
                                  <p className="text-[10px] font-bold text-blue-400 uppercase">Requested Time Out</p>
                                  <p className="font-semibold text-blue-900">{fmtDateTime(c.requested_time_out)}</p>
                                </div>
                              </div>
                              <p className="text-[11px] text-gray-600 mt-2"><strong>Reason:</strong> {c.reason}</p>
                              <p className="text-[10px] text-gray-400 mt-1">Requested {fmtDateTime(c.created_at)}</p>
                            </div>
                            <div className="flex gap-2 shrink-0">
                              <button
                                onClick={() => handleCorrectionDecision(c, true)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors"
                              >
                                <CheckCircle className="w-3.5 h-3.5" /> Approve
                              </button>
                              <button
                                onClick={() => handleCorrectionDecision(c, false)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-colors"
                              >
                                <XCircle className="w-3.5 h-3.5" /> Reject
                              </button>
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>

              <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-5 sm:p-6">
                <h2 className="text-base sm:text-lg font-bold text-gray-900 mb-3">Audit Trail (Last 200)</h2>
                {decidedCorrections.length === 0 ? (
                  <p className="text-xs text-gray-500">No decided corrections yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-xs sm:text-sm">
                      <thead>
                        <tr className="bg-gray-100 text-gray-700">
                          <th className="py-2 px-3 text-left font-bold">Staff</th>
                          <th className="py-2 px-3 text-center font-bold">Old Time In</th>
                          <th className="py-2 px-3 text-center font-bold">Old Time Out</th>
                          <th className="py-2 px-3 text-center font-bold">New Time In</th>
                          <th className="py-2 px-3 text-center font-bold">New Time Out</th>
                          <th className="py-2 px-3 text-center font-bold">Status</th>
                          <th className="py-2 px-3 text-left font-bold">Reason</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {decidedCorrections.map((c) => (
                          <tr key={c.id} className="hover:bg-gray-50">
                            <td className="py-2 px-3 font-semibold">{displayName(c)}</td>
                            <td className="py-2 px-3 text-center text-gray-600">{fmtDateTime(c.old_time_in)}</td>
                            <td className="py-2 px-3 text-center text-gray-600">{fmtDateTime(c.old_time_out)}</td>
                            <td className="py-2 px-3 text-center">{fmtDateTime(c.requested_time_in)}</td>
                            <td className="py-2 px-3 text-center">{fmtDateTime(c.requested_time_out)}</td>
                            <td className="py-2 px-3 text-center">
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                                c.status === 'approved'
                                  ? 'text-emerald-800 bg-emerald-50 border-emerald-200'
                                  : 'text-rose-800 bg-rose-50 border-rose-200'
                              }`}>
                                {c.status.toUpperCase()}
                              </span>
                            </td>
                            <td className="py-2 px-3 text-gray-600 max-w-[220px] truncate" title={c.reason}>{c.reason}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ============ SCAN PINS TAB ============ */}
          {tab === 'pins' && (
            <div className="space-y-4">
              <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-5 sm:p-6">
                <h2 className="text-base sm:text-lg font-bold text-gray-900 mb-1 flex items-center gap-2">
                  <KeyRound className="w-4.5 h-4.5 text-amber-600" /> Pending Scan PIN Verifications
                </h2>
                <p className="text-xs text-gray-500 mb-4">
                  Live 4-digit PINs generated while "4-Digit Scan PIN Verification" is ON. Tell the staff member their PIN — they enter it inline on their Dashboard and attendance is recorded at the exact scan time. This list refreshes automatically.
                </p>
                {pendingPins.length === 0 ? (
                  <p className="text-xs text-gray-500">
                    No pending PIN verifications right now{leaves.length === 0 && corrections.length === 0 ? ' — PINs appear here the moment a scan happens with the PIN toggle ON' : ''}.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {pendingPins.map((pin) => (
                      <div key={pin.id} className="border border-amber-200 bg-amber-50/40 rounded-md p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-gray-900">{pin.user_name || 'Staff Member'}</p>
                          <p className="text-[11px] text-gray-500">
                            {pin.department || 'Staff'} • {pin.action} • Scanned {fmtDateTime(pin.scanned_at)}
                            {pin.location_name ? ` • ${pin.location_name}` : ''}
                          </p>
                          <div className="mt-1.5 inline-flex items-center gap-2 bg-amber-100 border border-amber-300 rounded-md px-2.5 py-1">
                            <span className="text-[10px] font-bold uppercase text-amber-800">4-Digit PIN:</span>
                            <span className="text-base font-black tracking-[0.2em] text-amber-900 font-mono">
                              {pin.pin_code}
                            </span>
                          </div>
                        </div>
                        <button
                          onClick={() => handleDismissPin(pin)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-colors shrink-0"
                          title="Expire this PIN and notify the staff member"
                        >
                          <XCircle className="w-3.5 h-3.5" /> Dismiss PIN
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ============ HOLIDAYS TAB ============ */}
          {tab === 'holidays' && (
            <div className="space-y-4">
              <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-5 sm:p-6">
                <h2 className="text-base sm:text-lg font-bold text-gray-900 mb-4 flex items-center gap-2">
                  <Plus className="w-4.5 h-4.5 text-primary-600" /> Declare a Holiday
                </h2>
                <form onSubmit={handleAddHoliday} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-gray-700 mb-1.5">Holiday Name</label>
                    <input
                      type="text"
                      value={holidayForm.name}
                      onChange={(e) => setHolidayForm(prev => ({ ...prev, name: e.target.value }))}
                      placeholder="e.g. Rizal Day"
                      className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-500 focus:border-transparent text-sm"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1.5">Date</label>
                    <input
                      type="date"
                      value={holidayForm.date}
                      onChange={(e) => setHolidayForm(prev => ({ ...prev, date: e.target.value }))}
                      className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-500 focus:border-transparent text-sm"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1.5">Type</label>
                    <select
                      value={holidayForm.type}
                      onChange={(e) => setHolidayForm(prev => ({ ...prev, type: e.target.value }))}
                      className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-500 focus:border-transparent text-sm"
                    >
                      {Object.entries(HOLIDAY_TYPE_LABELS).map(([value, label]) => (
                        <option key={value} value={value}>{label}</option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-4">
                    <button
                      type="submit"
                      disabled={savingHoliday}
                      className="inline-flex items-center gap-2 bg-primary-600 text-white px-5 py-2.5 rounded-md font-bold text-xs sm:text-sm hover:bg-primary-700 transition-colors disabled:opacity-50"
                    >
                      <Plus className="w-4 h-4" />
                      {savingHoliday ? 'SAVING...' : 'ADD HOLIDAY'}
                    </button>
                  </div>
                </form>
              </div>

              <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-5 sm:p-6">
                <h2 className="text-base sm:text-lg font-bold text-gray-900 mb-3">Declared Holidays</h2>
                {holidays.length === 0 ? (
                  <p className="text-xs text-gray-500">
                    No holidays declared yet. Add Philippine regular and special non-working days so they are never counted as absences.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-xs sm:text-sm">
                      <thead>
                        <tr className="bg-gray-100 text-gray-700">
                          <th className="py-2 px-3 text-left font-bold">Date</th>
                          <th className="py-2 px-3 text-left font-bold">Name</th>
                          <th className="py-2 px-3 text-left font-bold">Type</th>
                          <th className="py-2 px-3 text-center font-bold">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {holidays.map((h) => (
                          <tr key={h.id} className="hover:bg-gray-50">
                            <td className="py-2 px-3 font-semibold text-gray-900">{String(h.holiday_date).slice(0, 10)}</td>
                            <td className="py-2 px-3">{h.name}</td>
                            <td className="py-2 px-3 text-gray-600">{HOLIDAY_TYPE_LABELS[h.holiday_type] || h.holiday_type}</td>
                            <td className="py-2 px-3 text-center">
                              <button
                                onClick={() => handleDeleteHoliday(h)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-rose-700 bg-rose-50 border border-rose-200 hover:bg-rose-100 text-[11px] font-bold transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" /> Remove
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* Shared in-app confirmation dialog */}
      <ConfirmDialog request={confirmReq} onClose={() => setConfirmReq(null)} />
    </div>
  )
}
