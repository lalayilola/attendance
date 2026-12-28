import { supabase } from '../lib/supabase'
import { getManilaDateKey } from './scheduleUtils'

export const LEAVE_TYPE_LABELS = {
  vacation: 'Vacation Leave',
  sick: 'Sick Leave',
  official_business: 'Official Business',
  cto: 'Compensatory Time Off (CTO)',
  maternity: 'Maternity Leave',
  paternity: 'Paternity Leave',
  emergency: 'Emergency Leave',
  other: 'Other Leave'
}

export const HOLIDAY_TYPE_LABELS = {
  regular: 'Regular Holiday',
  special_non_working: 'Special Non-Working Day',
  local: 'Local (Municipal) Holiday'
}

function pad2(n) {
  return String(n).padStart(2, '0')
}

/** Manila date key for a local Date built from (year, monthIndex, day). */
function localDateKey(year, monthIndex, day) {
  return `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`
}

/** Expands an inclusive YYYY-MM-DD range into an array of date keys (guarded). */
export function expandDateRangeKeys(startKey, endKey) {
  if (!startKey || !endKey || startKey > endKey) return []
  const keys = []
  const [sy, sm, sd] = startKey.split('-').map(Number)
  const [ey, em, ed] = endKey.split('-').map(Number)
  const cursor = new Date(sy, sm - 1, sd, 12)
  const end = new Date(ey, em - 1, ed, 12)
  let guard = 0
  while (cursor <= end && guard < 400) {
    keys.push(localDateKey(cursor.getFullYear(), cursor.getMonth(), cursor.getDate()))
    cursor.setDate(cursor.getDate() + 1)
    guard++
  }
  return keys
}

/** Map<dateKey, {name, type, label}> for every declared holiday. */
export function buildHolidayMap(holidays) {
  const map = {}
  ;(Array.isArray(holidays) ? holidays : []).forEach((h) => {
    if (!h?.holiday_date) return
    const key = String(h.holiday_date).slice(0, 10)
    map[key] = {
      name: h.name || 'Holiday',
      type: h.holiday_type || 'regular',
      label: HOLIDAY_TYPE_LABELS[h.holiday_type] || 'Holiday'
    }
  })
  return map
}

/** Map<dateKey, {type, label, requestId}> covering all APPROVED leave days. */
export function buildLeaveDayMap(leaves) {
  const map = {}
  ;(Array.isArray(leaves) ? leaves : []).forEach((l) => {
    if (!l || l.status !== 'approved') return
    const startKey = String(l.start_date || '').slice(0, 10)
    const endKey = String(l.end_date || '').slice(0, 10)
    expandDateRangeKeys(startKey, endKey).forEach((key) => {
      map[key] = {
        type: l.leave_type || 'other',
        label: LEAVE_TYPE_LABELS[l.leave_type] || 'Approved Leave',
        requestId: l.id
      }
    })
  })
  return map
}

/** All declared holidays, ordered by date. */
export async function fetchHolidays() {
  const { data, error } = await supabase
    .from('holidays')
    .select('*')
    .order('holiday_date', { ascending: true })
  if (error) {
    console.warn('Failed to fetch holidays (did you run update_holidays_leaves_corrections.sql?):', error.message)
    return []
  }
  return data || []
}

/** Leave requests visible to the caller: own requests (RLS also lets admins see all). */
export async function fetchLeaveRequests(profileId) {
  const query = supabase
    .from('leave_requests')
    .select('*')
    .order('created_at', { ascending: false })
  if (profileId) query.eq('user_id', profileId)
  const { data, error } = await query
  if (error) {
    console.warn('Failed to fetch leave requests:', error.message)
    return []
  }
  return data || []
}

/** Every leave request (admin view). */
export async function fetchAllLeaveRequests() {
  return fetchLeaveRequests(null)
}

export async function submitLeaveRequest({ userId, userName, leaveType, startDate, endDate, reason }) {
  const { data, error } = await supabase
    .from('leave_requests')
    .insert({
      user_id: userId,
      user_name: userName || null,
      leave_type: leaveType,
      start_date: startDate,
      end_date: endDate,
      reason: reason || ''
    })
    .select()
    .single()
  return { data, error }
}

/**
 * Submits correction requests for one or more attendance records.
 * entries: [{ record_id, requested_time_in (ISO|null), requested_time_out (ISO|null), reason }]
 */
export async function submitAttendanceCorrections(entries) {
  if (!Array.isArray(entries) || entries.length === 0) {
    return { data: null, error: { message: 'Nothing to submit' } }
  }
  const { data, error } = await supabase
    .from('attendance_corrections')
    .insert(entries)
    .select()
  return { data, error }
}

/** Corrections visible to the caller (own rows; admins see all via RLS). */
export async function fetchAttendanceCorrections({ status } = {}) {
  let query = supabase
    .from('attendance_corrections')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(200)
  if (status) query = query.eq('status', status)
  const { data, error } = await query
  if (error) {
    console.warn('Failed to fetch attendance corrections:', error.message)
    return []
  }
  return data || []
}

/** Admin decision RPC (applies the edit with audit trail when approving). */
export async function decideAttendanceCorrection(correctionId, approve) {
  const { data, error } = await supabase.rpc('decide_attendance_correction', {
    p_correction_id: correctionId,
    p_approve: approve
  })
  return { data, error }
}

/** Admin approve/reject for leave requests (direct update allowed by RLS). */
export async function decideLeaveRequest(requestId, approve, adminId) {
  const { error } = await supabase
    .from('leave_requests')
    .update({
      status: approve ? 'approved' : 'rejected',
      decided_by: adminId || null,
      decided_at: new Date().toISOString()
    })
    .eq('id', requestId)
  return { error }
}

/** 'HH:MM' from an ISO timestamp in Manila time. */
export function manilaTimeHHMM(dateInput) {
  if (!dateInput) return ''
  return new Date(dateInput)
    .toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Asia/Manila'
    })
    .slice(0, 5)
}

/** ISO timestamp built from a Manila date key + 'HH:MM' input. */
export function manilaDateTimeToISO(dateKey, hhmm) {
  if (!dateKey || !hhmm) return null
  const iso = new Date(`${dateKey}T${hhmm}:00+08:00`).toISOString()
  return Number.isNaN(new Date(iso).getTime()) ? null : iso
}

export { getManilaDateKey }
