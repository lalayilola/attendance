import { useEffect, useMemo, useState } from 'react'
import { X, AlertCircle, CheckCircle, FileEdit, Send, PlusCircle } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import {
  classifyRecordSession,
  normalizeSchedule,
  getManilaDateKey
} from '../utils/scheduleUtils'
import {
  manilaTimeHHMM,
  manilaDateTimeToISO,
  submitAttendanceCorrections
} from '../utils/attendanceDays'

const SESSION_LABELS = {
  MORNING: 'Morning (AM)',
  AFTERNOON: 'Afternoon (PM)',
  NIGHT: 'Night Shift'
}

export function CorrectionRequestModal({ day, onClose }) {
  const { profile } = useAuth()
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [successMsg, setSuccessMsg] = useState('')
  const [edits, setEdits] = useState({})

  const sched = useMemo(() => normalizeSchedule(profile?.work_schedule), [profile])

  // Rows = existing scans for the day + every enabled shift that has no scan.
  // This lets staff request fixes for missed punches AND for completely
  // unscanned sessions/days (record_id stays null for those new rows).
  const rows = useMemo(() => {
    const records = Array.isArray(day?.records) ? [...day.records] : []
    records.sort((a, b) => new Date(a.time_in) - new Date(b.time_in))

    const existing = records.map((rec) => ({
      uid: rec.id,
      record: rec,
      session: classifyRecordSession(rec, sched),
      isNewSession: false
    }))

    const covered = new Set(existing.map(r => r.session))
    const enabled = []
    if (sched.morning.enabled) enabled.push('MORNING')
    if (sched.afternoon.enabled) enabled.push('AFTERNOON')
    if (sched.night.enabled) enabled.push('NIGHT')

    const missing = enabled
      .filter(sessionKey => !covered.has(sessionKey))
      .map(sessionKey => ({
        uid: `new-${sessionKey}`,
        record: null,
        session: sessionKey,
        isNewSession: true
      }))

    return [...existing, ...missing]
  }, [day, sched])

  useEffect(() => {
    const next = {}
    rows.forEach((row) => {
      next[row.uid] = {
        timeIn: row.record ? manilaTimeHHMM(row.record.time_in) : '',
        timeOut: row.record ? manilaTimeHHMM(row.record.time_out) : ''
      }
    })
    setEdits(next)
  }, [rows])

  const handleChange = (uid, field, value) => {
    setEdits(prev => ({
      ...prev,
      [uid]: { ...prev[uid], [field]: value }
    }))
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setSuccessMsg('')

    if (!reason.trim()) {
      setError('Please explain the reason for this correction request.')
      return
    }

    const entries = []
    rows.forEach((row) => {
      const edit = edits[row.uid]
      if (!edit) return

      if (row.record) {
        // Edit of an existing scan: only changed values are submitted
        const dateKey = getManilaDateKey(row.record.time_in)
        const currentIn = manilaTimeHHMM(row.record.time_in)
        const currentOut = manilaTimeHHMM(row.record.time_out)

        const requestedInISO =
          edit.timeIn && edit.timeIn !== currentIn
            ? manilaDateTimeToISO(dateKey, edit.timeIn)
            : null
        const requestedOutISO =
          edit.timeOut && edit.timeOut !== currentOut
            ? manilaDateTimeToISO(dateKey, edit.timeOut)
            : null

        if (requestedInISO || requestedOutISO) {
          entries.push({
            record_id: row.record.id,
            user_id: profile.id,
            user_name: profile.full_name || null,
            requested_time_in: requestedInISO,
            requested_time_out: requestedOutISO,
            reason: reason.trim()
          })
        }
      } else {
        // Missing session: a Time In is required to create the session
        const dateKey = day?.dateKey
        if (!dateKey) return
        const requestedInISO = edit.timeIn ? manilaDateTimeToISO(dateKey, edit.timeIn) : null
        const requestedOutISO = edit.timeOut ? manilaDateTimeToISO(dateKey, edit.timeOut) : null

        if (!requestedInISO) {
          return // untouched empty row: skip silently
        }

        entries.push({
          record_id: null,
          user_id: profile.id,
          user_name: profile.full_name || null,
          date_key: dateKey,
          session_type: row.session,
          requested_time_in: requestedInISO,
          requested_time_out: requestedOutISO,
          reason: reason.trim()
        })
      }
    })

    const invalidNewRow = rows.find((row) => {
      if (row.record) return false
      const edit = edits[row.uid]
      return edit && edit.timeOut && !edit.timeIn
    })
    if (invalidNewRow) {
      setError(
        `To add the missing ${SESSION_LABELS[invalidNewRow.session] || invalidNewRow.session} session, a Time In is required (Time Out alone cannot create a session).`
      )
      return
    }

    if (entries.length === 0) {
      setError('Nothing to submit. Change an existing time, or fill in a Time In for a missing session.')
      return
    }

    setSubmitting(true)
    try {
      const { error: submitError } = await submitAttendanceCorrections(entries)
      if (submitError) throw submitError
      setSuccessMsg(
        `Correction request${entries.length > 1 ? 's' : ''} submitted. An admin will review and apply the fix — you'll see a "Corrected" badge once approved.`
      )
    } catch (err) {
      console.error('Correction submission failed:', err)
      setError(
        'Failed to submit correction request: ' +
        (err?.message || 'make sure update_holidays_leaves_corrections.sql was re-run in Supabase.')
      )
    } finally {
      setSubmitting(false)
    }
  }

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && onClose) onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Request Attendance Correction"
      onClick={(e) => {
        if (e.target === e.currentTarget && onClose) onClose()
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px] animate-fade-in"
    >
      <div className="bg-white rounded-panel shadow-modal border border-slate-200 w-full max-w-lg max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-primary-800 bg-primary-700 rounded-t-panel">
          <div className="flex items-center gap-2 text-white">
            <FileEdit className="w-5 h-5" />
            <h2 className="text-base sm:text-lg font-bold tracking-tight">Request Attendance Correction</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-control hover:bg-white/15 transition-colors text-white"
            title="Close"
            aria-label="Close correction request dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-5">
          <div>
            <p className="text-xs font-bold text-gray-500 uppercase tracking-wider">Date</p>
            <p className="text-sm font-semibold text-gray-900">{day?.formattedDate || day?.dateKey}</p>
            <p className="text-[11px] text-gray-500 mt-1">
              Edit an existing punch, or fill in a Time In for a session with no scan that day — admins can approve either.
            </p>
          </div>

          {/* Per-session editable rows (existing scans + missing sessions) */}
          <div className="space-y-3">
            {rows.length === 0 && (
              <p className="text-xs text-gray-500">No sessions are enabled on this schedule.</p>
            )}
            {rows.map((row) => (
              <div
                key={row.uid}
                className={`border rounded-lg p-3 ${
                  row.isNewSession
                    ? 'border-teal-300 bg-teal-50/40'
                    : 'border-gray-200 bg-gray-50/60'
                }`}
              >
                <p className="text-xs font-bold text-gray-700 mb-2 uppercase tracking-wide flex items-center gap-1.5">
                  {SESSION_LABELS[row.session] || row.session}
                  {row.isNewSession && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-control text-[10px] font-semibold text-teal-800 bg-teal-50 border border-teal-200">
                      <PlusCircle className="w-2.5 h-2.5" /> No scan — will be created
                    </span>
                  )}
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                      {row.isNewSession ? 'Time In (required)' : 'New Time In'}
                    </label>
                    <input
                      type="time"
                      value={edits[row.uid]?.timeIn || ''}
                      onChange={(e) => handleChange(row.uid, 'timeIn', e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-gray-300 rounded-md text-sm focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                      {row.isNewSession ? 'Time Out (optional)' : 'New Time Out'}
                    </label>
                    <input
                      type="time"
                      value={edits[row.uid]?.timeOut || ''}
                      onChange={(e) => handleChange(row.uid, 'timeOut', e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-gray-300 rounded-md text-sm focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Reason */}
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1.5">Reason for Correction</label>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              required
              className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-500 focus:border-transparent text-sm"
              placeholder="e.g. Scanner was offline during lunch; I was on-site 8:00 AM - 5:00 PM but no morning scan was recorded."
            />
          </div>

          {error && (
            <div className="flex items-start gap-2 p-2.5 rounded-md bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {successMsg && (
            <div className="flex items-start gap-2 p-2.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
              <CheckCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-md border border-gray-300 text-gray-700 text-xs font-bold hover:bg-gray-50 transition-colors"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-primary-600 hover:bg-primary-700 text-white text-xs font-bold transition-colors disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              {submitting ? 'SUBMITTING...' : 'SUBMIT REQUEST'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
