import { useState, useEffect, useMemo, useCallback } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { LiveClock } from '../components/LiveClock'
import { AttendanceCalendar } from '../components/AttendanceCalendar'
import { QRScannerModal } from '../components/QRScannerModal'
import { supabase } from '../lib/supabase'
import { cacheAttendanceList, getCachedAttendanceList } from '../utils/offlineSync'
import {
  classifyRecordSession,
  normalizeSchedule,
  getScheduleBadgeText,
  buildOfficialHoursLabel,
  isRecordLate
} from '../utils/scheduleUtils'
import {
  fetchHolidays,
  fetchLeaveRequests,
  buildHolidayMap,
  buildLeaveDayMap
} from '../utils/attendanceDays'
import { 
  Clock, 
  CheckCircle, 
  AlertTriangle, 
  TrendingUp, 
  LogIn, 
  LogOut, 
  QrCode, 
  Sun, 
  Sunset,
  Moon,
  Users,
  History,
  Shield,
  UserCheck,
  Hourglass,
  Search,
  Calendar,
  CalendarClock,
  MapPin,
  KeyRound
} from 'lucide-react'

export function Dashboard() {
  const { profile } = useAuth()
  const isAdmin = profile?.role === 'admin'
  const navigate = useNavigate()

  // User state
  const [attendanceRecords, setAttendanceRecords] = useState([])
  const [holidayMap, setHolidayMap] = useState({})
  const [leaveDayMap, setLeaveDayMap] = useState({})
  const [loading, setLoading] = useState(true)
  const [scannerOpen, setScannerOpen] = useState(false)
  const [scannerMode, setScannerMode] = useState('TIME IN')

  // Staff scan-PIN verification (inline, non-blocking)
  const [myPinPending, setMyPinPending] = useState(null)
  const [pinInput, setPinInput] = useState('')
  const [pinVerifying, setPinVerifying] = useState(false)
  const [pinError, setPinError] = useState('')
  const [pinSuccess, setPinSuccess] = useState('')
  const [stats, setStats] = useState({
    totalHours: 0,
    presentDays: 0,
    absentDays: 0,
    lateDays: 0
  })

  // Admin state
  const [requireScanPin, setRequireScanPin] = useState(false)
  const [savingPinSetting, setSavingPinSetting] = useState(false)
  const [adminStats, setAdminStats] = useState({
    totalStaff: 0,
    presentToday: 0,
    currentlyIn: 0,
    pendingApprovals: 0
  })
  const [todayStaffData, setTodayStaffData] = useState([])
  const [pinNotice, setPinNotice] = useState('')
  const [staffSearch, setStaffSearch] = useState('')
  const [opsPending, setOpsPending] = useState({ leaves: 0, corrections: 0, pins: 0 })

  useEffect(() => {
    if (profile) {
      if (isAdmin) {
        fetchAdminDashboard()
        supabase
          .from('app_settings')
          .select('value')
          .eq('key', 'require_scan_pin')
          .maybeSingle()
          .then(({ data }) => {
            if (data) setRequireScanPin(Boolean(data.value))
          })
      } else {
        fetchUserAttendance()
      }
    }
  }, [profile, isAdmin])

  const handleToggleScanPin = async () => {
    if (savingPinSetting) return
    const nextVal = !requireScanPin
    setSavingPinSetting(true)
    setRequireScanPin(nextVal)
    try {
      const { error } = await supabase
        .from('app_settings')
        .upsert({ key: 'require_scan_pin', value: nextVal, updated_at: new Date().toISOString() })
      if (error) throw error
    } catch (err) {
      console.error('Failed to update scan PIN setting:', err)
      setRequireScanPin(!nextVal)
      setPinNotice('Could not save PIN setting. Make sure you ran update_schedule_and_offline.sql in Supabase.')
      setTimeout(() => setPinNotice(''), 6000)
    } finally {
      setSavingPinSetting(false)
    }
  }

  useEffect(() => {
    if (!profile || isAdmin) return
    let cancelled = false
    ;(async () => {
      const [holidays, leaves] = await Promise.all([
        fetchHolidays(),
        fetchLeaveRequests(profile.id)
      ])
      if (cancelled) return
      setHolidayMap(buildHolidayMap(holidays))
      setLeaveDayMap(buildLeaveDayMap(leaves))
    })()
    return () => { cancelled = true }
  }, [profile, isAdmin])

  useEffect(() => {
    if (!isAdmin && attendanceRecords.length > 0) {
      calculateUserStats(attendanceRecords)
    }
  }, [holidayMap, leaveDayMap])

  // Pending workload indicators for the Operations quick action (admin)
  const fetchOpsPendingCounts = useCallback(async () => {
    try {
      const countQuery = (table) =>
        supabase.from(table).select('id', { count: 'exact', head: true }).eq('status', 'pending')
      const [leaves, corrections, pins] = await Promise.all([
        countQuery('leave_requests'),
        countQuery('attendance_corrections'),
        countQuery('pending_pin_verifications')
      ])
      setOpsPending({
        leaves: leaves.count || 0,
        corrections: corrections.count || 0,
        pins: pins.count || 0
      })
    } catch (err) {
      console.warn('Operations pending counts unavailable:', err?.message || err)
    }
  }, [])

  useEffect(() => {
    if (!isAdmin) return
    fetchOpsPendingCounts()
    const timer = setInterval(fetchOpsPendingCounts, 15000)
    return () => clearInterval(timer)
  }, [isAdmin, fetchOpsPendingCounts])

  useEffect(() => {
    if (!profile) return
    const handleSynced = () => {
      if (isAdmin) fetchAdminDashboard()
      else fetchUserAttendance()
    }
    window.addEventListener('attendance-synced', handleSynced)
    return () => window.removeEventListener('attendance-synced', handleSynced)
  }, [profile, isAdmin])

  const handleOpenScanner = (mode) => {
    setScannerMode(mode)
    setScannerOpen(true)
  }

  // ==========================================
  // STAFF SCAN-PIN VERIFICATION (inline strip)
  // ==========================================
  const fetchMyPinPending = useCallback(async () => {
    if (!profile || isAdmin || profile.status !== 'approved') return
    try {
      const { data, error } = await supabase.rpc('get_my_pending_pin_verifications')
      if (error) return
      const row = Array.isArray(data) ? data[0] : data
      setMyPinPending(row || null)
    } catch {
      // ignore transient errors
    }
  }, [profile, isAdmin])

  useEffect(() => {
    if (!profile || isAdmin || profile.status !== 'approved') return
    fetchMyPinPending()
    const timer = setInterval(fetchMyPinPending, 5000)
    const handlePinUpdated = () => {
      fetchMyPinPending()
      fetchUserAttendance()
    }
    window.addEventListener('pin-verification-updated', handlePinUpdated)
    window.addEventListener('attendance-synced', handlePinUpdated)
    return () => {
      clearInterval(timer)
      window.removeEventListener('pin-verification-updated', handlePinUpdated)
      window.removeEventListener('attendance-synced', handlePinUpdated)
    }
  }, [profile, isAdmin, fetchMyPinPending])

  const pendingPinInfo = useMemo(() => {
    if (!myPinPending) return null
    const sched = normalizeSchedule(profile?.work_schedule)
    const session = classifyRecordSession({ time_in: myPinPending.scanned_at }, sched)
    const sessionLabel =
      session === 'MORNING' ? 'Morning' : session === 'NIGHT' ? 'Night' : 'Afternoon'
    const actionLabel = myPinPending.action === 'TIME OUT' ? 'Time Out' : 'Time In'
    const scannedAt = myPinPending.scanned_at
      ? new Date(myPinPending.scanned_at).toLocaleTimeString('en-US', {
          hour: '2-digit',
          minute: '2-digit',
          hour12: true,
          timeZone: 'Asia/Manila'
        })
      : '--:--'
    return { session, sessionLabel, actionLabel, scannedAt }
  }, [myPinPending, profile])

  const handleVerifyScanPin = async (e) => {
    e.preventDefault()
    const cleaned = pinInput.replace(/\D/g, '').slice(0, 4)
    if (!myPinPending || cleaned.length !== 4) {
      setPinError('Enter the 4-digit PIN given by the Admin.')
      return
    }
    setPinVerifying(true)
    setPinError('')
    try {
      const { data, error } = await supabase.rpc('verify_attendance_pin', {
        p_verification_id: myPinPending.id,
        p_pin_code: cleaned
      })
      if (error) throw error
      if (data?.success) {
        setMyPinPending(null)
        setPinInput('')
        setPinSuccess(
          `${data.action} verified — recorded at your exact scan time (${pendingPinInfo?.scannedAt}).`
        )
        setTimeout(() => setPinSuccess(''), 6000)
        window.dispatchEvent(new CustomEvent('attendance-synced', { detail: { syncedCount: 1, remaining: 0 } }))
      } else {
        setPinError(data?.error || 'Incorrect PIN. Ask the Admin and try again.')
      }
    } catch (err) {
      setPinError(err?.message || 'Verification failed. Please try again.')
    } finally {
      setPinVerifying(false)
    }
  }

  // ==========================================
  // STAFF / USER LOGIC
  // ==========================================
  const fetchUserAttendance = async () => {
    try {
      setLoading(true)
      const { data, error } = await supabase
        .from('attendance_records')
        .select('*')
        .eq('user_id', profile.id)
        .order('time_in', { ascending: false })

      if (error) throw error
      setAttendanceRecords(data || [])
      cacheAttendanceList(`user_${profile.id}`, data || [])
      calculateUserStats(data || [])
    } catch (error) {
      console.error('Error fetching attendance:', error)
      const cached = getCachedAttendanceList(`user_${profile?.id}`)
      if (cached) {
        setAttendanceRecords(cached)
        calculateUserStats(cached)
      }
    } finally {
      setLoading(false)
    }
  }

  const calculateUserStats = (records) => {
    const now = new Date()
    const currentMonth = now.getMonth()
    const currentYear = now.getFullYear()

    const monthRecords = records.filter(record => {
      const recordDate = new Date(record.time_in)
      return recordDate.getMonth() === currentMonth && recordDate.getFullYear() === currentYear
    })

    const uniqueDays = new Set(monthRecords.map(r => new Date(r.time_in).toDateString()))
    
    let totalHours = 0
    let presentDays = 0
    let lateDays = 0

    uniqueDays.forEach(dayStr => {
      const dayRecords = monthRecords.filter(r => new Date(r.time_in).toDateString() === dayStr)
      const hasCompleteRecords = dayRecords.every(r => r.time_out)
      
      if (hasCompleteRecords) {
        presentDays++
        dayRecords.forEach(record => {
          if (record.time_in && record.time_out) {
            const inTime = new Date(record.time_in)
            const outTime = new Date(record.time_out)
            totalHours += (outTime - inTime) / (1000 * 60 * 60)
          }
          
          if (isRecordLate(record, profile?.work_schedule)) {
            lateDays++
          }
        })
      }
    })

    // Working days exclude weekends, declared holidays and approved leave days
    const workingDays = new Set()
    for (let i = 1; i <= now.getDate(); i++) {
      const date = new Date(currentYear, currentMonth, i)
      const key = date.toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' })
      const isWeekend = date.getDay() === 0 || date.getDay() === 6
      if (!isWeekend && !holidayMap[key] && !leaveDayMap[key]) {
        workingDays.add(date.toDateString())
      }
    }

    setStats({
      totalHours: totalHours.toFixed(1),
      presentDays,
      absentDays: Math.max(0, workingDays.size - presentDays),
      lateDays
    })
  }

  // Today's shift status for current user (Philippine Time + employee schedule)
  const todaySessions = useMemo(() => {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' })
    const sched = normalizeSchedule(profile?.work_schedule)
    const todayRecords = attendanceRecords.filter(r => {
      if (!r.time_in) return false
      return new Date(r.time_in).toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' }) === today
    })

    const amRec = todayRecords.find(r => classifyRecordSession(r, sched) === 'MORNING')
    const pmRec = todayRecords.find(r => classifyRecordSession(r, sched) === 'AFTERNOON')
    const ntRec = todayRecords.find(r => classifyRecordSession(r, sched) === 'NIGHT')

    const fmt = (d) => d ? new Date(d).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Manila' }) : null

    return {
      sched,
      amIn: fmt(amRec?.time_in),
      amOut: fmt(amRec?.time_out),
      pmIn: fmt(pmRec?.time_in),
      pmOut: fmt(pmRec?.time_out),
      ntIn: fmt(ntRec?.time_in),
      ntOut: fmt(ntRec?.time_out),
    }
  }, [attendanceRecords, profile])

  // ==========================================
  // ADMIN LOGIC
  // ==========================================
  const fetchAdminDashboard = async () => {
    try {
      setLoading(true)

      // 1. Fetch profiles
      const { data: profilesData, error: profError } = await supabase
        .from('profiles')
        .select('*')
      if (profError) throw profError

      const allProfiles = profilesData || []
      const staffProfiles = allProfiles.filter(p => p.role === 'user')
      const approvedStaff = staffProfiles.filter(p => p.status === 'approved')
      const pendingStaff = staffProfiles.filter(p => p.status === 'pending')

      const profileMap = new Map(allProfiles.map(p => [p.id, p]))

      // 2. Fetch today's attendance records (Philippine Time)
      const todayDateStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' })
      const { data: recData, error: recError } = await supabase
        .from('attendance_records')
        .select('*')
        .gte('time_in', `${todayDateStr}T00:00:00+08:00`)
        .order('time_in', { ascending: false })

      if (recError) throw recError

      const todayRecords = recData || []

      // Calculate distinct staff present today
      const presentStaffIds = new Set(todayRecords.map(r => r.user_id))

      // Staff currently on duty (time_out is null on their latest record)
      const openSessions = todayRecords.filter(r => !r.time_out)
      const currentlyOnDuty = new Set(openSessions.map(r => r.user_id))

      setAdminStats({
        totalStaff: approvedStaff.length,
        presentToday: presentStaffIds.size,
        currentlyIn: currentlyOnDuty.size,
        pendingApprovals: pendingStaff.length
      })

      // Group today's records by staff user
      const userDayMap = {}
      todayRecords.forEach(rec => {
        const uProfile = profileMap.get(rec.user_id)
        // Skip records belonging to admins if any
        if (uProfile?.role === 'admin') return

        if (!userDayMap[rec.user_id]) {
          userDayMap[rec.user_id] = {
            user_id: rec.user_id,
            user: uProfile || { full_name: 'Unknown Staff', email: '' },
            morningRecord: null,
            afternoonRecord: null,
            nightRecord: null
          }
        }

        const session = classifyRecordSession(rec, uProfile?.work_schedule)
        if (session === 'MORNING') {
          if (!userDayMap[rec.user_id].morningRecord) {
            userDayMap[rec.user_id].morningRecord = rec
          }
        } else if (session === 'NIGHT') {
          if (!userDayMap[rec.user_id].nightRecord) {
            userDayMap[rec.user_id].nightRecord = rec
          }
        } else {
          if (!userDayMap[rec.user_id].afternoonRecord) {
            userDayMap[rec.user_id].afternoonRecord = rec
          }
        }
      })

      setTodayStaffData(Object.values(userDayMap))
    } catch (error) {
      console.error('Error fetching admin dashboard:', error)
    } finally {
      setLoading(false)
    }
  }

  const filteredTodayStaff = useMemo(() => {
    if (!staffSearch.trim()) return todayStaffData
    const q = staffSearch.toLowerCase()
    return todayStaffData.filter(item => 
      item.user?.full_name?.toLowerCase().includes(q) ||
      item.user?.email?.toLowerCase().includes(q) ||
      item.user?.department?.toLowerCase().includes(q) ||
      item.user?.position?.toLowerCase().includes(q)
    )
  }, [todayStaffData, staffSearch])

  const formatClock = (dateString) => {
    if (!dateString) return '--:--'
    return new Date(dateString).toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZone: 'Asia/Manila'
    })
  }

  const renderClockWithLocation = (timeStr, record, isTimeIn = true) => {
    if (!timeStr) return <span className="text-gray-400">--:--</span>

    const locName = isTimeIn ? record?.time_in_location : record?.time_out_location
    const lat = isTimeIn ? record?.time_in_latitude : record?.time_out_latitude
    const lng = isTimeIn ? record?.time_in_longitude : record?.time_out_longitude
    const hasCoords = lat !== null && lat !== undefined && lng !== null && lng !== undefined
    const displayLoc = locName || (hasCoords ? `${Number(lat).toFixed(4)}, ${Number(lng).toFixed(4)}` : null)

    return (
      <div className="flex flex-col items-center">
        <span className={isTimeIn ? 'text-emerald-700 font-bold' : 'text-blue-700 font-bold'}>
          {formatClock(timeStr)}
        </span>
        {displayLoc && (
          hasCoords ? (
            <a
              href={`https://www.google.com/maps?q=${lat},${lng}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-0.5 mt-0.5 text-[10px] text-emerald-800 hover:text-emerald-950 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-1 py-0.2 rounded transition-colors max-w-[110px] truncate font-normal"
              title={`${displayLoc} (Click to open map)`}
              onClick={(e) => e.stopPropagation()}
            >
              <MapPin className="w-2.5 h-2.5 flex-shrink-0 text-emerald-600" />
              <span className="truncate">{displayLoc}</span>
            </a>
          ) : (
            <span
              className="inline-flex items-center gap-0.5 mt-0.5 text-[10px] text-gray-600 bg-gray-100 px-1 py-0.2 rounded max-w-[110px] truncate font-normal"
              title={displayLoc}
            >
              <MapPin className="w-2.5 h-2.5 flex-shrink-0 text-gray-400" />
              <span className="truncate">{displayLoc}</span>
            </span>
          )
        )}
      </div>
    )
  }

  // ==========================================
  // RENDER: ADMIN VIEW
  // ==========================================
  if (isAdmin) {
    return (
      <div className="space-y-4 sm:space-y-5 animate-fade-in">
        {/* Admin Welcome Header */}
        <div className="bg-gradient-to-r from-primary-700 via-primary-800 to-primary-900 rounded-lg px-4 py-3 sm:px-5 sm:py-3.5 text-white shadow-sm">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 mb-0.5">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-white/20 text-white uppercase tracking-wider">
                  <Shield size={11} /> Administrator Portal
                </span>
              </div>
              <h1 className="text-lg sm:text-xl lg:text-2xl font-bold tracking-tight leading-snug">
                Welcome, {profile?.full_name?.split(' ')[0] || 'Admin'}!
              </h1>
              <p className="text-primary-100 text-xs mt-0.5">
                Municipality Staff Attendance & Live Monitoring Overview
              </p>
            </div>
            <LiveClock />
          </div>
        </div>

        {/* Admin Quick Action Hub */}
        <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-5 sm:p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-gray-900 tracking-tight">Administrative Actions</h2>
              <p className="text-xs sm:text-sm text-gray-500">Review staff attendance records or manage employee registrations</p>
            </div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-primary-50 text-primary-700 border border-primary-200 self-start sm:self-auto">
              Admin Portal
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
            <Link
              to="/history"
              className="flex items-center justify-center gap-2.5 bg-gradient-to-r from-primary-600 to-primary-700 text-white py-3.5 px-4 rounded-md font-bold text-xs sm:text-sm hover:from-primary-700 hover:to-primary-800 transition-all active:scale-[0.98] shadow-sm hover:shadow-md cursor-pointer tracking-wide text-center"
            >
              <History className="w-4 h-4 sm:w-5 sm:h-5" />
              Overall Attendance History
            </Link>

            <Link
              to="/admin"
              className="flex items-center justify-center gap-2.5 bg-gradient-to-r from-purple-600 to-purple-700 text-white py-3.5 px-4 rounded-md font-bold text-xs sm:text-sm hover:from-purple-700 hover:to-purple-800 transition-all active:scale-[0.98] shadow-sm hover:shadow-md cursor-pointer tracking-wide text-center"
            >
              <Users className="w-4 h-4 sm:w-5 sm:h-5" />
              Manage Staff & Approvals
            </Link>

            <Link
              to="/admin-operations"
              className="flex items-center justify-center gap-2.5 bg-gradient-to-r from-teal-600 to-emerald-600 text-white py-3.5 px-4 rounded-md font-bold text-xs sm:text-sm hover:from-teal-700 hover:to-emerald-700 transition-all active:scale-[0.98] shadow-sm hover:shadow-md cursor-pointer tracking-wide text-center"
              title={`Pending workload: ${opsPending.leaves} leave request(s), ${opsPending.corrections} correction(s), ${opsPending.pins} scan PIN(s)`}
            >
              <CalendarClock className="w-4 h-4 sm:w-5 sm:h-5" />
              <span>Leaves, Holidays & Corrections</span>
              {(opsPending.leaves + opsPending.corrections + opsPending.pins) > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-amber-400 text-amber-950 text-[10px] font-extrabold shadow-sm">
                  {opsPending.leaves + opsPending.corrections + opsPending.pins} pending
                </span>
              )}
            </Link>
          </div>

          {/* Admin Security Toggle: 4-Digit Scan PIN Verification */}
          <div className="mt-4 pt-3.5 border-t border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start sm:items-center gap-2.5">
              <div className={`p-2 rounded-lg shrink-0 ${requireScanPin ? 'bg-amber-100 text-amber-700' : 'bg-gray-100 text-gray-500'}`}>
                <KeyRound className="w-4 h-4" />
              </div>
              <div>
                <p className="text-xs sm:text-sm font-bold text-gray-900">
                  4-Digit Scan PIN Verification
                </p>
                <p className="text-[11px] text-gray-500">
                  When ON, scans generate a 4-digit PIN shown to you under Operations → Scan PINs; the staff enters it inline on their Dashboard (exact scan time preserved).
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleToggleScanPin}
              disabled={savingPinSetting}
              className={`self-start sm:self-auto px-3.5 py-2 rounded-lg font-bold text-xs inline-flex items-center gap-2 transition-colors shrink-0 shadow-sm border ${
                requireScanPin
                  ? 'bg-amber-500 hover:bg-amber-600 text-white border-amber-600'
                  : 'bg-gray-100 hover:bg-gray-200 text-gray-700 border-gray-300'
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${requireScanPin ? 'bg-white animate-pulse' : 'bg-gray-400'}`} />
              {requireScanPin ? 'PIN Required: ON' : 'PIN Required: OFF'}
            </button>
          </div>
        </div>

        {/* Admin Overview Stats */}
        {pinNotice && (
          <div className="flex items-center gap-2.5 p-3 rounded-md bg-rose-50 border border-rose-200 text-rose-800 text-xs sm:text-sm font-semibold">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{pinNotice}</span>
          </div>
        )}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3.5">
          <div className="bg-gradient-to-br from-blue-500 to-blue-600 rounded-lg p-3 sm:p-3.5 text-white shadow-sm">
            <div className="flex items-center justify-between mb-1">
              <Users className="w-4 h-4 sm:w-5 sm:h-5 opacity-85" />
              <span className="text-lg sm:text-xl font-bold">{adminStats.totalStaff}</span>
            </div>
            <p className="text-blue-100 text-[11px] sm:text-xs font-medium">Approved Staff</p>
          </div>

          <div className="bg-gradient-to-br from-emerald-500 to-emerald-600 rounded-lg p-3 sm:p-3.5 text-white shadow-sm">
            <div className="flex items-center justify-between mb-1">
              <UserCheck className="w-4 h-4 sm:w-5 sm:h-5 opacity-85" />
              <span className="text-lg sm:text-xl font-bold">{adminStats.presentToday}</span>
            </div>
            <p className="text-emerald-100 text-[11px] sm:text-xs font-medium">Present Today</p>
          </div>

          <div className="bg-gradient-to-br from-amber-500 to-amber-600 rounded-lg p-3 sm:p-3.5 text-white shadow-sm">
            <div className="flex items-center justify-between mb-1">
              <Clock className="w-4 h-4 sm:w-5 sm:h-5 opacity-85" />
              <span className="text-lg sm:text-xl font-bold">{adminStats.currentlyIn}</span>
            </div>
            <p className="text-amber-100 text-[11px] sm:text-xs font-medium">Currently On Duty</p>
          </div>

          <div className="bg-gradient-to-br from-rose-500 to-rose-600 rounded-lg p-3 sm:p-3.5 text-white shadow-sm">
            <div className="flex items-center justify-between mb-1">
              <Hourglass className="w-4 h-4 sm:w-5 sm:h-5 opacity-85" />
              <span className="text-lg sm:text-xl font-bold">{adminStats.pendingApprovals}</span>
            </div>
            <p className="text-rose-100 text-[11px] sm:text-xs font-medium">Pending Approvals</p>
          </div>
        </div>

        {/* Today's Staff Attendance Activity */}
        <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-5 sm:p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
            <div>
              <div className="flex items-center gap-2">
                <Calendar className="w-5 h-5 text-primary-600" />
                <h2 className="text-lg sm:text-xl font-bold text-gray-900 tracking-tight">
                  Today's Staff Activity
                </h2>
              </div>
              <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
                Real-time Civil Service DTR attendance logged today (Philippine Standard Time)
              </p>
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search staff name..."
                value={staffSearch}
                onChange={(e) => setStaffSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 text-xs sm:text-sm border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-500 focus:border-transparent"
              />
            </div>
          </div>

          {loading ? (
            <div className="space-y-3">
              {[...Array(4)].map((_, i) => (
                <div key={i} className="h-14 bg-gray-100 rounded-md animate-pulse"></div>
              ))}
            </div>
          ) : filteredTodayStaff.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center text-gray-500">
              <Clock className="w-12 h-12 text-gray-300 mb-2" />
              <p className="font-semibold text-gray-700">No staff attendance recorded yet today</p>
              <p className="text-xs text-gray-400 mt-1">Staff will appear here automatically as they scan their QR code</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="bg-gray-100 text-gray-700 text-xs border-b border-gray-200">
                    <th className="py-3 px-4 text-left font-bold">Staff Member</th>
                    <th className="py-3 px-3 text-center font-bold">
                      <span className="inline-flex items-center gap-1 text-amber-700">
                        <Sun size={12} /> Morning In
                      </span>
                    </th>
                    <th className="py-3 px-3 text-center font-bold">
                      <span className="inline-flex items-center gap-1 text-amber-700">
                        <Sun size={12} /> Morning Out
                      </span>
                    </th>
                    <th className="py-3 px-3 text-center font-bold">
                      <span className="inline-flex items-center gap-1 text-blue-700">
                        <Sunset size={12} /> Afternoon In
                      </span>
                    </th>
                    <th className="py-3 px-3 text-center font-bold">
                      <span className="inline-flex items-center gap-1 text-blue-700">
                        <Sunset size={12} /> Afternoon Out
                      </span>
                    </th>
                    {filteredTodayStaff.some(i => i.nightRecord || i.user?.work_schedule?.night?.enabled) && (
                      <>
                        <th className="py-3 px-3 text-center font-bold">
                          <span className="inline-flex items-center gap-1 text-indigo-700">
                            <Moon size={12} /> Night In
                          </span>
                        </th>
                        <th className="py-3 px-3 text-center font-bold">
                          <span className="inline-flex items-center gap-1 text-indigo-700">
                            <Moon size={12} /> Night Out
                          </span>
                        </th>
                      </>
                    )}
                    <th className="py-3 px-4 text-center font-bold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-xs sm:text-sm">
                  {filteredTodayStaff.map((item) => {
                    const amIn = formatClock(item.morningRecord?.time_in)
                    const amOut = formatClock(item.morningRecord?.time_out)
                    const pmIn = formatClock(item.afternoonRecord?.time_in)
                    const pmOut = formatClock(item.afternoonRecord?.time_out)

                    const isCurrentlyIn = 
                      (item.morningRecord?.time_in && !item.morningRecord?.time_out) ||
                      (item.afternoonRecord?.time_in && !item.afternoonRecord?.time_out) ||
                      (item.nightRecord?.time_in && !item.nightRecord?.time_out)

                    return (
                      <tr key={item.user_id} className="hover:bg-gray-50/80 transition-colors">
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2.5">
                            <div className="w-8 h-8 rounded-full bg-primary-100 text-primary-700 font-bold flex items-center justify-center text-xs flex-shrink-0">
                              {item.user?.full_name ? item.user.full_name[0].toUpperCase() : 'U'}
                            </div>
                            <div>
                              <p className="font-bold text-gray-900 leading-tight">
                                {item.user?.full_name || 'Staff Member'}
                              </p>
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-gray-500 mt-0.5">
                                {item.user?.department && (
                                  <span className="font-semibold text-primary-700 bg-primary-50 px-1.5 py-0.2 rounded border border-primary-200/60">
                                    {item.user.department}
                                  </span>
                                )}
                                {item.user?.position && (
                                  <span className="text-gray-600 font-medium">
                                    • {item.user.position}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-3 text-center font-medium text-gray-700">
                          {renderClockWithLocation(item.morningRecord?.time_in, item.morningRecord, true)}
                        </td>
                        <td className="py-3 px-3 text-center font-medium text-gray-700">
                          {renderClockWithLocation(item.morningRecord?.time_out, item.morningRecord, false)}
                        </td>
                        <td className="py-3 px-3 text-center font-medium text-gray-700">
                          {renderClockWithLocation(item.afternoonRecord?.time_in, item.afternoonRecord, true)}
                        </td>
                        <td className="py-3 px-3 text-center font-medium text-gray-700">
                          {renderClockWithLocation(item.afternoonRecord?.time_out, item.afternoonRecord, false)}
                        </td>
                        {filteredTodayStaff.some(i => i.nightRecord || i.user?.work_schedule?.night?.enabled) && (
                          <>
                            <td className="py-3 px-3 text-center font-medium text-gray-700">
                              {renderClockWithLocation(item.nightRecord?.time_in, item.nightRecord, true)}
                            </td>
                            <td className="py-3 px-3 text-center font-medium text-gray-700">
                              {renderClockWithLocation(item.nightRecord?.time_out, item.nightRecord, false)}
                            </td>
                          </>
                        )}
                        <td className="py-3 px-4 text-center">
                          {isCurrentlyIn ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span> On Duty
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded text-xs font-semibold text-gray-600 bg-gray-100 border border-gray-200">
                              Timed Out
                            </span>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    )
  }

  // ==========================================
  // RENDER: STAFF / USER VIEW
  // ==========================================
  return (
    <div className="space-y-4 sm:space-y-5 animate-fade-in">
      {/* Welcome Section */}
      <div className="bg-gradient-to-r from-primary-600 to-primary-800 rounded-lg px-4 py-3 sm:px-5 sm:py-3.5 text-white shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl lg:text-2xl font-bold tracking-tight leading-snug">
              Welcome back, {profile?.full_name?.split(' ')[0] || 'User'}!
            </h1>
            <p className="text-primary-100 text-xs mt-0.5">
              Attendance overview • Schedule: <strong className="text-white">{getScheduleBadgeText(profile?.work_schedule)}</strong> ({buildOfficialHoursLabel(profile?.work_schedule)})
            </p>
          </div>
          <LiveClock />
        </div>
      </div>

      {/* Quick Actions (Placed right below Welcome and Clock) */}
      <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4 sm:mb-5">
          <div>
            <h2 className="text-lg sm:text-xl font-bold text-gray-900 tracking-tight">Quick Actions</h2>
            <p className="text-xs sm:text-sm text-gray-500">Scan QR directly from another phone or upload an image</p>
          </div>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-primary-50 text-primary-700 border border-primary-200 self-start sm:self-auto">
            <QrCode className="w-3.5 h-3.5" /> Auto-Scanner
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
          <button 
            onClick={() => handleOpenScanner('TIME IN')}
            className="flex items-center justify-center gap-2.5 bg-gradient-to-r from-emerald-600 to-green-600 text-white py-3.5 px-5 rounded-md font-bold text-sm hover:from-emerald-700 hover:to-green-700 transition-all active:scale-[0.98] shadow-sm hover:shadow-md cursor-pointer tracking-wide"
          >
            <LogIn className="w-5 h-5" />
            TIME IN
          </button>
          <button 
            onClick={() => handleOpenScanner('TIME OUT')}
            className="flex items-center justify-center gap-2.5 bg-gradient-to-r from-rose-600 to-red-600 text-white py-3.5 px-5 rounded-md font-bold text-sm hover:from-rose-700 hover:to-red-700 transition-all active:scale-[0.98] shadow-sm hover:shadow-md cursor-pointer tracking-wide"
          >
            <LogOut className="w-5 h-5" />
            TIME OUT
          </button>
        </div>

        {/* Scan-PIN verification strip (sits right above the session times) */}
        {!isAdmin && pinSuccess && (
          <div className="mt-4 flex items-center gap-2.5 bg-emerald-50 border border-emerald-200 rounded-lg px-3.5 py-2.5 text-xs font-semibold text-emerald-800">
            <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{pinSuccess}</span>
          </div>
        )}

        {!isAdmin && myPinPending && pendingPinInfo && (
          <form
            onSubmit={handleVerifyScanPin}
            className="mt-4 bg-amber-50 border-2 border-amber-300 rounded-lg px-3.5 py-3 space-y-2.5"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                  <KeyRound className="w-4 h-4 animate-pulse" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-gray-900 leading-snug">
                    PIN code required to verify attendance — {pendingPinInfo.sessionLabel} {pendingPinInfo.actionLabel}
                  </p>
                  <p className="text-[11px] text-gray-600">
                    Scanned at {pendingPinInfo.scannedAt}
                    {myPinPending.location_name ? ` • ${myPinPending.location_name}` : ''} — enter the 4-digit PIN from the Admin to record it with this exact time.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="••••"
                  aria-label="4-digit scan PIN"
                  className="w-24 text-center text-lg font-black tracking-[0.35em] font-mono py-1.5 px-2 border-2 border-amber-300 rounded-md focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-200"
                />
                <button
                  type="submit"
                  disabled={pinVerifying || pinInput.length !== 4}
                  className="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded-md font-bold text-xs transition-colors shadow-sm"
                >
                  {pinVerifying ? 'Verifying...' : 'Verify'}
                </button>
              </div>
            </div>
            {pinError && (
              <p className="text-[11px] font-semibold text-rose-700">{pinError}</p>
            )}
          </form>
        )}

        {/* Today's Assigned Shift Session Status */}
        <div className="mt-4 pt-4 border-t border-gray-100 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          {todaySessions.sched.morning.enabled && (
            <>
              <div className={`p-2.5 rounded-md border ${
                todaySessions.amIn ? 'bg-emerald-50/70 border-emerald-200' : 'bg-gray-50 border-gray-200'
              }`}>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[10px] font-bold text-gray-500 uppercase tracking-wider flex items-center gap-1">
                    <Sun size={11} className="text-amber-500" /> Morning In
                  </span>
                  {todaySessions.amIn && <CheckCircle size={12} className="text-emerald-600" />}
                </div>
                <span className={`font-bold text-sm ${todaySessions.amIn ? 'text-emerald-900' : 'text-gray-400'}`}>
                  {todaySessions.amIn || '--:--'}
                </span>
              </div>

              <div className={`p-2.5 rounded-md border ${
                todaySessions.amOut ? 'bg-emerald-50/70 border-emerald-200' : 'bg-gray-50 border-gray-200'
              }`}>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[10px] font-bold text-gray-500 uppercase tracking-wider flex items-center gap-1">
                    <Sun size={11} className="text-amber-500" /> Morning Out
                  </span>
                  {todaySessions.amOut && <CheckCircle size={12} className="text-emerald-600" />}
                </div>
                <span className={`font-bold text-sm ${todaySessions.amOut ? 'text-emerald-900' : 'text-gray-400'}`}>
                  {todaySessions.amOut || '--:--'}
                </span>
              </div>
            </>
          )}

          {todaySessions.sched.afternoon.enabled && (
            <>
              <div className={`p-2.5 rounded-md border ${
                todaySessions.pmIn ? 'bg-blue-50/70 border-blue-200' : 'bg-gray-50 border-gray-200'
              }`}>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[10px] font-bold text-gray-500 uppercase tracking-wider flex items-center gap-1">
                    <Sunset size={11} className="text-orange-500" /> Afternoon In
                  </span>
                  {todaySessions.pmIn && <CheckCircle size={12} className="text-blue-600" />}
                </div>
                <span className={`font-bold text-sm ${todaySessions.pmIn ? 'text-blue-900' : 'text-gray-400'}`}>
                  {todaySessions.pmIn || '--:--'}
                </span>
              </div>

              <div className={`p-2.5 rounded-md border ${
                todaySessions.pmOut ? 'bg-blue-50/70 border-blue-200' : 'bg-gray-50 border-gray-200'
              }`}>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[10px] font-bold text-gray-500 uppercase tracking-wider flex items-center gap-1">
                    <Sunset size={11} className="text-orange-500" /> Afternoon Out
                  </span>
                  {todaySessions.pmOut && <CheckCircle size={12} className="text-blue-600" />}
                </div>
                <span className={`font-bold text-sm ${todaySessions.pmOut ? 'text-blue-900' : 'text-gray-400'}`}>
                  {todaySessions.pmOut || '--:--'}
                </span>
              </div>
            </>
          )}

          {todaySessions.sched.night.enabled && (
            <>
              <div className={`p-2.5 rounded-md border ${
                todaySessions.ntIn ? 'bg-indigo-50/70 border-indigo-200' : 'bg-gray-50 border-gray-200'
              }`}>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[10px] font-bold text-gray-500 uppercase tracking-wider flex items-center gap-1">
                    <Moon size={11} className="text-indigo-500" /> Night In
                  </span>
                  {todaySessions.ntIn && <CheckCircle size={12} className="text-indigo-600" />}
                </div>
                <span className={`font-bold text-sm ${todaySessions.ntIn ? 'text-indigo-900' : 'text-gray-400'}`}>
                  {todaySessions.ntIn || '--:--'}
                </span>
              </div>

              <div className={`p-2.5 rounded-md border ${
                todaySessions.ntOut ? 'bg-indigo-50/70 border-indigo-200' : 'bg-gray-50 border-gray-200'
              }`}>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[10px] font-bold text-gray-500 uppercase tracking-wider flex items-center gap-1">
                    <Moon size={11} className="text-indigo-500" /> Night Out
                  </span>
                  {todaySessions.ntOut && <CheckCircle size={12} className="text-indigo-600" />}
                </div>
                <span className={`font-bold text-sm ${todaySessions.ntOut ? 'text-indigo-900' : 'text-gray-400'}`}>
                  {todaySessions.ntOut || '--:--'}
                </span>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Statistics Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3.5">
        <div className="bg-gradient-to-br from-blue-500 to-blue-600 rounded-lg p-3 sm:p-3.5 text-white shadow-sm hover:shadow-md transition-shadow">
          <div className="flex items-center justify-between mb-1">
            <Clock className="w-4 h-4 sm:w-5 sm:h-5 opacity-85" />
            <span className="text-lg sm:text-xl font-bold">{stats.totalHours}h</span>
          </div>
          <p className="text-blue-100 text-[11px] sm:text-xs font-medium">Total Hours This Month</p>
        </div>

        <div className="bg-gradient-to-br from-emerald-500 to-emerald-600 rounded-lg p-3 sm:p-3.5 text-white shadow-sm hover:shadow-md transition-shadow">
          <div className="flex items-center justify-between mb-1">
            <CheckCircle className="w-4 h-4 sm:w-5 sm:h-5 opacity-85" />
            <span className="text-lg sm:text-xl font-bold">{stats.presentDays}</span>
          </div>
          <p className="text-emerald-100 text-[11px] sm:text-xs font-medium">Days Present</p>
        </div>

        <div className="bg-gradient-to-br from-rose-500 to-rose-600 rounded-lg p-3 sm:p-3.5 text-white shadow-sm hover:shadow-md transition-shadow">
          <div className="flex items-center justify-between mb-1">
            <AlertTriangle className="w-4 h-4 sm:w-5 sm:h-5 opacity-85" />
            <span className="text-lg sm:text-xl font-bold">{stats.absentDays}</span>
          </div>
          <p className="text-rose-100 text-[11px] sm:text-xs font-medium">Days Absent</p>
        </div>

        <div className="bg-gradient-to-br from-amber-500 to-amber-600 rounded-lg p-3 sm:p-3.5 text-white shadow-sm hover:shadow-md transition-shadow">
          <div className="flex items-center justify-between mb-1">
            <TrendingUp className="w-4 h-4 sm:w-5 sm:h-5 opacity-85" />
            <span className="text-lg sm:text-xl font-bold">{stats.lateDays}</span>
          </div>
          <p className="text-amber-100 text-[11px] sm:text-xs font-medium">Late Arrivals</p>
        </div>
      </div>

      {/* Attendance Calendar */}
      <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-5 sm:p-6">
        <h2 className="text-lg sm:text-xl font-bold text-gray-900 mb-5 sm:mb-6 tracking-tight">Attendance Calendar</h2>
        {loading ? (
          <div className="flex items-center justify-center h-64">
            <div className="animate-spin rounded-full h-10 w-10 border-2 border-primary-600 border-t-transparent"></div>
          </div>
        ) : (
          <AttendanceCalendar
            attendanceRecords={attendanceRecords}
            workSchedule={profile?.work_schedule}
            holidays={holidayMap}
            leaveDays={leaveDayMap}
            onSelectDay={(dateKey) => navigate(`/history?date=${dateKey}`)}
          />
        )}
      </div>

      {/* QR Scanner Modal */}
      <QRScannerModal
        isOpen={scannerOpen}
        initialMode={scannerMode}
        onClose={() => setScannerOpen(false)}
        onSuccess={() => {
          fetchUserAttendance()
        }}
      />
    </div>
  )
}
