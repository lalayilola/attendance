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
  Building2,
  MapPin,
  KeyRound,
  MinusCircle
} from 'lucide-react'
import {
  Card,
  CardHeader,
  CardBody,
  StatCard,
  StatusBadge,
  AlertBanner,
  Button,
  Input,
  TableContainer,
  Table,
  TableHead,
  TableBody,
  TableRow,
  TableHeaderCell,
  TableCell,
  LoadingState,
  EmptyState
} from '../components/ui'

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
        <span className={`tabular-nums text-xs sm:text-sm font-semibold ${isTimeIn ? 'text-emerald-700' : 'text-primary-700'}`}>
          {formatClock(timeStr)}
        </span>
        {displayLoc && (
          hasCoords ? (
            <a
              href={`https://www.google.com/maps?q=${lat},${lng}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-0.5 mt-0.5 text-[10px] text-slate-600 hover:text-primary-700 bg-slate-100 hover:bg-primary-50 border border-slate-200 px-1.5 py-0.5 rounded-control transition-colors max-w-[116px] truncate font-medium"
              title={`${displayLoc} (Click to open map)`}
              onClick={(e) => e.stopPropagation()}
            >
              <MapPin className="w-2.5 h-2.5 shrink-0 text-slate-500" />
              <span className="truncate">{displayLoc}</span>
            </a>
          ) : (
            <span
              className="inline-flex items-center gap-0.5 mt-0.5 text-[10px] text-slate-600 bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded-control max-w-[116px] truncate font-medium"
              title={displayLoc}
            >
              <MapPin className="w-2.5 h-2.5 shrink-0 text-slate-400" />
              <span className="truncate">{displayLoc}</span>
            </span>
          )
        )}
      </div>
    )
  }

  // Reusable attendance shift slot card (Completed / Pending / Unavailable)
  const renderShiftSlot = ({ label, icon: Icon, iconColor, enabled, timeValue }) => {
    if (!enabled) {
      return (
        <div className="p-3 rounded-control border border-dashed border-slate-200 bg-slate-50/70">
          <div className="flex items-center justify-between gap-1 mb-1.5">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-400">
              <Icon className="w-3.5 h-3.5 text-slate-300 shrink-0" />
              {label}
            </span>
            <MinusCircle className="w-3.5 h-3.5 text-slate-300 shrink-0" />
          </div>
          <p className="text-sm font-semibold text-slate-400 tabular-nums">Not Scheduled</p>
          <p className="text-[11px] text-slate-400 mt-0.5">Unavailable</p>
        </div>
      )
    }

    const isCompleted = Boolean(timeValue)
    return (
      <div
        className={`p-3 rounded-control border transition-colors ${
          isCompleted
            ? 'bg-emerald-50/60 border-emerald-200'
            : 'bg-white border-slate-200'
        }`}
      >
        <div className="flex items-center justify-between gap-1 mb-1.5">
          <span className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${
            isCompleted ? 'text-slate-800' : 'text-slate-600'
          }`}>
            <Icon className={`w-3.5 h-3.5 shrink-0 ${iconColor}`} />
            {label}
          </span>
          {isCompleted ? (
            <CheckCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
          ) : (
            <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          )}
        </div>
        <p className={`text-base font-bold tabular-nums leading-tight ${
          isCompleted ? 'text-emerald-900' : 'text-slate-400'
        }`}>
          {timeValue || '--:--'}
        </p>
        <p className={`text-[11px] font-medium mt-0.5 ${
          isCompleted ? 'text-emerald-700' : 'text-slate-500'
        }`}>
          {isCompleted ? 'Completed' : 'Pending'}
        </p>
      </div>
    )
  }

  // ==========================================
  // RENDER: ADMIN VIEW
  // ==========================================
  if (isAdmin) {
    const totalOpsPending = opsPending.leaves + opsPending.corrections + opsPending.pins

    return (
      <div className="space-y-5 animate-fade-in">
        {/* Admin Welcome Section */}
        <Card className="border-l-4 border-l-primary-700">
          <CardBody className="py-4">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  <StatusBadge status="primary" icon={Shield}>
                    Administrator Portal
                  </StatusBadge>
                </div>
                <h1 className="ui-page-title">
                  Welcome, {profile?.full_name?.split(' ')[0] || 'Admin'}
                </h1>
                <p className="ui-page-subtitle">
                  Municipality staff attendance and live monitoring overview
                </p>
              </div>
              <LiveClock />
            </div>
          </CardBody>
        </Card>

        {/* Admin Overview Stats */}
        {pinNotice && (
          <AlertBanner type="error" onDismiss={() => setPinNotice('')}>
            {pinNotice}
          </AlertBanner>
        )}

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <StatCard
            label="Approved Staff"
            value={adminStats.totalStaff}
            icon={Users}
            tone="primary"
          />
          <StatCard
            label="Present Today"
            value={adminStats.presentToday}
            icon={UserCheck}
            tone="success"
          />
          <StatCard
            label="Currently On Duty"
            value={adminStats.currentlyIn}
            icon={Clock}
            tone="warning"
          />
          <StatCard
            label="Pending Approvals"
            value={adminStats.pendingApprovals}
            icon={Hourglass}
            tone="danger"
          />
        </div>

        {/* Admin Quick Action Hub */}
        <Card>
          <CardHeader
            title="Administrative Actions"
            subtitle="Review attendance records, manage staff accounts, and process requests"
            icon={Shield}
          />
          <CardBody className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <Link
                to="/history"
                className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-control border border-primary-600 bg-primary-600 hover:bg-primary-700 text-white font-semibold text-xs sm:text-sm transition-colors shadow-panel"
              >
                <History className="w-4 h-4 shrink-0" />
                <span>Overall Attendance History</span>
              </Link>

              <Link
                to="/admin"
                className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-control border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold text-xs sm:text-sm transition-colors shadow-panel"
              >
                <Users className="w-4 h-4 text-primary-600 shrink-0" />
                <span>Manage Staff & Approvals</span>
              </Link>

              <Link
                to="/admin-operations"
                className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-control border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold text-xs sm:text-sm transition-colors shadow-panel"
                title={`Pending workload: ${opsPending.leaves} leave request(s), ${opsPending.corrections} correction(s), ${opsPending.pins} scan PIN(s)`}
              >
                <CalendarClock className="w-4 h-4 text-primary-600 shrink-0" />
                <span className="truncate">Leaves, Holidays & Corrections</span>
                {totalOpsPending > 0 && (
                  <StatusBadge status="warning" className="ml-0.5 tabular-nums">
                    {totalOpsPending}
                  </StatusBadge>
                )}
              </Link>

              <Link
                to="/admin-departments"
                className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-control border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold text-xs sm:text-sm transition-colors shadow-panel"
                title="Add or remove the departments/offices shown on the registration form"
              >
                <Building2 className="w-4 h-4 text-primary-600 shrink-0" />
                <span className="truncate">Manage Departments</span>
              </Link>
            </div>

            {/* Admin Security Toggle: 4-Digit Scan PIN Verification */}
            <div className="pt-4 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <div className={`w-8 h-8 rounded-control border flex items-center justify-center shrink-0 ${
                  requireScanPin
                    ? 'bg-amber-50 border-amber-200 text-amber-700'
                    : 'bg-slate-100 border-slate-200 text-slate-500'
                }`}>
                  <KeyRound className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-semibold text-slate-900">
                    4-Digit Scan PIN Verification
                  </p>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    When enabled, scans generate a 4-digit PIN under Operations → Scan PINs; staff enter it on their Dashboard while preserving exact scan time.
                  </p>
                </div>
              </div>
              <Button
                variant={requireScanPin ? 'primary' : 'secondary'}
                size="sm"
                onClick={handleToggleScanPin}
                disabled={savingPinSetting}
                className={`self-start sm:self-auto shrink-0 ${
                  requireScanPin ? 'bg-amber-600 border-amber-600 hover:bg-amber-700 hover:border-amber-700' : ''
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${requireScanPin ? 'bg-white' : 'bg-slate-400'}`} />
                {requireScanPin ? 'PIN Required: ON' : 'PIN Required: OFF'}
              </Button>
            </div>
          </CardBody>
        </Card>

        {/* Today's Staff Attendance Activity */}
        <Card>
          <CardHeader
            title="Today's Staff Activity"
            subtitle="Real-time attendance logged today (Philippine Standard Time)"
            icon={Calendar}
            actions={
              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  size="sm"
                  type="text"
                  placeholder="Search staff name..."
                  value={staffSearch}
                  onChange={(e) => setStaffSearch(e.target.value)}
                  className="pl-9"
                />
              </div>
            }
          />
          <CardBody>
            {loading ? (
              <LoadingState message="Loading today's attendance..." />
            ) : filteredTodayStaff.length === 0 ? (
              <EmptyState
                icon={Clock}
                title="No staff attendance recorded yet today"
                description="Staff records will appear here automatically as employees scan their QR code."
              />
            ) : (
              <TableContainer>
                <Table>
                  <TableHead>
                    <TableRow className="hover:bg-transparent">
                      <TableHeaderCell>Staff Member</TableHeaderCell>
                      <TableHeaderCell className="text-center">
                        <span className="inline-flex items-center gap-1">
                          <Sun size={12} className="text-amber-500" /> Morning In
                        </span>
                      </TableHeaderCell>
                      <TableHeaderCell className="text-center">
                        <span className="inline-flex items-center gap-1">
                          <Sun size={12} className="text-amber-500" /> Morning Out
                        </span>
                      </TableHeaderCell>
                      <TableHeaderCell className="text-center">
                        <span className="inline-flex items-center gap-1">
                          <Sunset size={12} className="text-primary-600" /> Afternoon In
                        </span>
                      </TableHeaderCell>
                      <TableHeaderCell className="text-center">
                        <span className="inline-flex items-center gap-1">
                          <Sunset size={12} className="text-primary-600" /> Afternoon Out
                        </span>
                      </TableHeaderCell>
                      {filteredTodayStaff.some(i => i.nightRecord || i.user?.work_schedule?.night?.enabled) && (
                        <>
                          <TableHeaderCell className="text-center">
                            <span className="inline-flex items-center gap-1">
                              <Moon size={12} className="text-indigo-500" /> Night In
                            </span>
                          </TableHeaderCell>
                          <TableHeaderCell className="text-center">
                            <span className="inline-flex items-center gap-1">
                              <Moon size={12} className="text-indigo-500" /> Night Out
                            </span>
                          </TableHeaderCell>
                        </>
                      )}
                      <TableHeaderCell className="text-center">Status</TableHeaderCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {filteredTodayStaff.map((item) => {
                      const isCurrentlyIn =
                        (item.morningRecord?.time_in && !item.morningRecord?.time_out) ||
                        (item.afternoonRecord?.time_in && !item.afternoonRecord?.time_out) ||
                        (item.nightRecord?.time_in && !item.nightRecord?.time_out)

                      return (
                        <TableRow key={item.user_id}>
                          <TableCell>
                            <div className="flex items-center gap-2.5">
                              <div className="w-8 h-8 rounded-control bg-primary-50 border border-primary-100 text-primary-700 font-bold flex items-center justify-center text-xs shrink-0">
                                {item.user?.full_name ? item.user.full_name[0].toUpperCase() : 'U'}
                              </div>
                              <div className="min-w-0">
                                <p className="font-semibold text-slate-900 leading-tight truncate">
                                  {item.user?.full_name || 'Staff Member'}
                                </p>
                                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 mt-0.5">
                                  {item.user?.department && (
                                    <span className="font-medium text-primary-700">
                                      {item.user.department}
                                    </span>
                                  )}
                                  {item.user?.department && item.user?.position && (
                                    <span className="text-slate-300">·</span>
                                  )}
                                  {item.user?.position && (
                                    <span className="text-slate-500">
                                      {item.user.position}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                          </TableCell>
                          <TableCell className="text-center">
                            {renderClockWithLocation(item.morningRecord?.time_in, item.morningRecord, true)}
                          </TableCell>
                          <TableCell className="text-center">
                            {renderClockWithLocation(item.morningRecord?.time_out, item.morningRecord, false)}
                          </TableCell>
                          <TableCell className="text-center">
                            {renderClockWithLocation(item.afternoonRecord?.time_in, item.afternoonRecord, true)}
                          </TableCell>
                          <TableCell className="text-center">
                            {renderClockWithLocation(item.afternoonRecord?.time_out, item.afternoonRecord, false)}
                          </TableCell>
                          {filteredTodayStaff.some(i => i.nightRecord || i.user?.work_schedule?.night?.enabled) && (
                            <>
                              <TableCell className="text-center">
                                {renderClockWithLocation(item.nightRecord?.time_in, item.nightRecord, true)}
                              </TableCell>
                              <TableCell className="text-center">
                                {renderClockWithLocation(item.nightRecord?.time_out, item.nightRecord, false)}
                              </TableCell>
                            </>
                          )}
                          <TableCell className="text-center">
                            {isCurrentlyIn ? (
                              <StatusBadge status="present">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                                On Duty
                              </StatusBadge>
                            ) : (
                              <StatusBadge status="neutral">Timed Out</StatusBadge>
                            )}
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </CardBody>
        </Card>
      </div>
    )
  }

  // ==========================================
  // RENDER: STAFF / USER VIEW
  // ==========================================
  return (
    <div className="space-y-5 animate-fade-in">
      {/* 1. Welcome Section */}
      <Card className="border-l-4 border-l-primary-700">
        <CardBody className="py-4">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <StatusBadge status="primary">Employee Portal</StatusBadge>
                <span className="text-xs text-slate-500 font-medium">
                  {getScheduleBadgeText(profile?.work_schedule)}
                </span>
              </div>
              <h1 className="ui-page-title">
                Welcome back, {profile?.full_name?.split(' ')[0] || 'User'}
              </h1>
              <p className="ui-page-subtitle">
                Personal attendance overview · Official hours: <span className="font-semibold text-slate-700">{buildOfficialHoursLabel(profile?.work_schedule)}</span>
              </p>
            </div>
            <LiveClock />
          </div>
        </CardBody>
      </Card>

      {/* 2. Statistics Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard
          label="Total Hours This Month"
          value={`${stats.totalHours}h`}
          icon={Clock}
          tone="primary"
        />
        <StatCard
          label="Days Present"
          value={stats.presentDays}
          icon={CheckCircle}
          tone="success"
        />
        <StatCard
          label="Days Absent"
          value={stats.absentDays}
          icon={AlertTriangle}
          tone="danger"
        />
        <StatCard
          label="Late Arrivals"
          value={stats.lateDays}
          icon={TrendingUp}
          tone="warning"
        />
      </div>

      {/* 3. Quick Actions & Today's Attendance Schedule */}
      <Card>
        <CardHeader
          title="Quick Actions"
          subtitle="Record attendance by scanning your QR code or uploading an image"
          icon={QrCode}
          actions={
            <StatusBadge status="primary" icon={QrCode}>
              Auto-Scanner
            </StatusBadge>
          }
        />
        <CardBody className="space-y-4">
          {/* Primary Attendance Action Buttons */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => handleOpenScanner('TIME IN')}
              className="group flex items-center justify-between gap-3 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white py-3.5 px-5 rounded-control border border-emerald-700/20 shadow-panel transition-colors text-left"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-control bg-white/15 flex items-center justify-center shrink-0">
                  <LogIn className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold tracking-wide leading-tight">TIME IN</p>
                  <p className="text-[11px] text-emerald-100 mt-0.5">Scan QR to start shift</p>
                </div>
              </div>
              <QrCode className="w-4 h-4 opacity-75 group-hover:opacity-100 shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => handleOpenScanner('TIME OUT')}
              className="group flex items-center justify-between gap-3 bg-rose-600 hover:bg-rose-700 active:bg-rose-800 text-white py-3.5 px-5 rounded-control border border-rose-700/20 shadow-panel transition-colors text-left"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-control bg-white/15 flex items-center justify-center shrink-0">
                  <LogOut className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold tracking-wide leading-tight">TIME OUT</p>
                  <p className="text-[11px] text-rose-100 mt-0.5">Scan QR to end shift</p>
                </div>
              </div>
              <QrCode className="w-4 h-4 opacity-75 group-hover:opacity-100 shrink-0" />
            </button>
          </div>

          {/* Scan-PIN Verification Messages */}
          {!isAdmin && pinSuccess && (
            <AlertBanner type="success">{pinSuccess}</AlertBanner>
          )}

          {!isAdmin && myPinPending && pendingPinInfo && (
            <form
              onSubmit={handleVerifyScanPin}
              className="bg-amber-50 border border-amber-300 rounded-panel px-4 py-3 space-y-2.5"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-control bg-amber-100 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
                    <KeyRound className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-semibold text-slate-900 leading-snug">
                      PIN code required — {pendingPinInfo.sessionLabel} {pendingPinInfo.actionLabel}
                    </p>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Scanned at <span className="font-semibold tabular-nums">{pendingPinInfo.scannedAt}</span>
                      {myPinPending.location_name ? ` · ${myPinPending.location_name}` : ''}. Enter the 4-digit PIN from the Admin to record this exact time.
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
                    className="w-24 text-center text-base font-bold tracking-[0.35em] font-mono py-1.5 px-2 bg-white border border-amber-300 rounded-control focus:outline-none focus:border-amber-600 focus:ring-2 focus:ring-amber-200"
                  />
                  <Button
                    type="submit"
                    disabled={pinVerifying || pinInput.length !== 4}
                    size="sm"
                    className="bg-amber-600 border-amber-600 hover:bg-amber-700 hover:border-amber-700"
                  >
                    {pinVerifying ? 'Verifying...' : 'Verify'}
                  </Button>
                </div>
              </div>
              {pinError && (
                <p className="text-xs font-medium text-rose-700">{pinError}</p>
              )}
            </form>
          )}

          {/* Today's Attendance Schedule */}
          <div className="pt-4 border-t border-slate-200">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                Today's Attendance Schedule
              </h3>
              <div className="flex items-center gap-3 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-emerald-600" /> Completed
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-slate-300" /> Pending
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full border border-dashed border-slate-400" /> Unavailable
                </span>
              </div>
            </div>

            <div className={`grid grid-cols-2 gap-2.5 sm:gap-3 ${
              todaySessions.sched.night.enabled ? 'lg:grid-cols-6' : 'sm:grid-cols-4'
            }`}>
              {renderShiftSlot({
                label: 'Morning In',
                icon: Sun,
                iconColor: 'text-amber-500',
                enabled: todaySessions.sched.morning.enabled,
                timeValue: todaySessions.amIn
              })}
              {renderShiftSlot({
                label: 'Morning Out',
                icon: Sun,
                iconColor: 'text-amber-500',
                enabled: todaySessions.sched.morning.enabled,
                timeValue: todaySessions.amOut
              })}
              {renderShiftSlot({
                label: 'Afternoon In',
                icon: Sunset,
                iconColor: 'text-primary-600',
                enabled: todaySessions.sched.afternoon.enabled,
                timeValue: todaySessions.pmIn
              })}
              {renderShiftSlot({
                label: 'Afternoon Out',
                icon: Sunset,
                iconColor: 'text-primary-600',
                enabled: todaySessions.sched.afternoon.enabled,
                timeValue: todaySessions.pmOut
              })}
              {todaySessions.sched.night.enabled && (
                <>
                  {renderShiftSlot({
                    label: 'Night In',
                    icon: Moon,
                    iconColor: 'text-indigo-500',
                    enabled: true,
                    timeValue: todaySessions.ntIn
                  })}
                  {renderShiftSlot({
                    label: 'Night Out',
                    icon: Moon,
                    iconColor: 'text-indigo-500',
                    enabled: true,
                    timeValue: todaySessions.ntOut
                  })}
                </>
              )}
            </div>
          </div>
        </CardBody>
      </Card>

      {/* 4. Attendance Calendar */}
      <Card>
        <CardHeader
          title="Attendance Calendar"
          subtitle="Click any date to open its detailed record in History"
          icon={Calendar}
        />
        <CardBody>
          {loading ? (
            <LoadingState message="Loading attendance calendar..." />
          ) : (
            <AttendanceCalendar
              attendanceRecords={attendanceRecords}
              workSchedule={profile?.work_schedule}
              holidays={holidayMap}
              leaveDays={leaveDayMap}
              onSelectDay={(dateKey) => navigate(`/history?date=${dateKey}`)}
            />
          )}
        </CardBody>
      </Card>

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
