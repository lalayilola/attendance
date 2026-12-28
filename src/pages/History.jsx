import { useEffect, useState, useMemo } from 'react'
import { useLocation } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import {
  History as HistoryIcon,
  Calendar,
  Clock,
  AlertCircle,
  Download,
  Search,
  ChevronDown,
  CheckCircle,
  Clock as ClockIcon,
  TrendingUp,
  Sun,
  Sunset,
  Moon,
  User,
  Users,
  Shield,
  FileSpreadsheet,
  FileEdit,
  MapPin
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { generateDTRPDF } from '../utils/generateDTRPDF'
import { classifyRecordSession, computeDayAttendanceStatus, computeDayShortfall, isRecordLate, normalizeSchedule } from '../utils/scheduleUtils'
import { cacheAttendanceList, getCachedAttendanceList } from '../utils/offlineSync'
import { downloadStyledExcel } from '../utils/excelExport'
import {
  fetchHolidays,
  fetchLeaveRequests,
  buildHolidayMap,
  expandDateRangeKeys,
  LEAVE_TYPE_LABELS
} from '../utils/attendanceDays'
import { CorrectionRequestModal } from '../components/CorrectionRequestModal'

export function History() {
  const { profile } = useAuth()
  const isAdmin = profile?.role === 'admin'

  const [attendance, setAttendance] = useState([])
  const [staffProfiles, setStaffProfiles] = useState([])
  const [selectedStaffFilter, setSelectedStaffFilter] = useState('all')
  const [loading, setLoading] = useState(true)
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [generatingPDF, setGeneratingPDF] = useState(false)
  const [searchTerm, setSearchTerm] = useState('')
  const [statusFilter, setStatusFilter] = useState('all') // 'all' | 'completed' | 'in-progress'
  const [sortOrder, setSortOrder] = useState('desc') // 'desc' | 'asc'
  const [currentPage, setCurrentPage] = useState(1)
  const itemsPerPage = 10
  const [correctionDay, setCorrectionDay] = useState(null)
  const [holidayMap, setHolidayMap] = useState({})
  const [leaveEntries, setLeaveEntries] = useState([])
  const [highlightDateKey, setHighlightDateKey] = useState('')
  const [notice, setNotice] = useState({ type: '', text: '' })

  const flash = (text, type = 'success') => {
    setNotice({ type, text })
    setTimeout(() => setNotice({ type: '', text: '' }), 5000)
  }

  // DTR (CSC Form 48) fields entered by the admin before download
  const [dtrRegularDays, setDtrRegularDays] = useState('')
  const [dtrSaturdays, setDtrSaturdays] = useState('')
  const [dtrInChargeName, setDtrInChargeName] = useState('')
  const [dtrInChargePosition, setDtrInChargePosition] = useState('')

  // Read ?date=YYYY-MM-DD (and optional ?staff=<id>) deep links coming from the
  // Dashboard calendar so the exact clicked day is filtered and highlighted.
  const location = useLocation()

  useEffect(() => {
    if (!profile) return
    const params = new URLSearchParams(location.search)
    const dateParam = params.get('date')
    const staffParam = params.get('staff')
    const isDate = dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam)

    fetchAttendance()
    loadExcusedContext()

    if (isDate) {
      setStartDate(dateParam)
      setEndDate(dateParam)
      setHighlightDateKey(dateParam)
      setStatusFilter('all')
      setSearchTerm('')
      setCurrentPage(1)
    } else {
      const now = new Date()
      const firstDay = new Date(now.getFullYear(), now.getMonth(), 1)
      const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0)
      setStartDate(firstDay.toISOString().split('T')[0])
      setEndDate(lastDay.toISOString().split('T')[0])
      setHighlightDateKey('')
    }

    if (staffParam && isAdmin) {
      setSelectedStaffFilter(staffParam)
    }
  }, [profile, isAdmin])

  // Scroll the deep-linked day into view once records are rendered
  useEffect(() => {
    if (!highlightDateKey || loading) return
    const timer = setTimeout(() => {
      const el =
        document.getElementById(`day-row-${highlightDateKey}`) ||
        document.getElementById(`day-row-${highlightDateKey}-m`)
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 350)
    return () => clearTimeout(timer)
  }, [highlightDateKey, loading])

  // Holidays + approved leave days for excused-day badges and empty-state hints
  const loadExcusedContext = async () => {
    try {
      const [holidays, leaves] = await Promise.all([
        fetchHolidays(),
        fetchLeaveRequests(isAdmin ? null : profile?.id)
      ])
      setHolidayMap(buildHolidayMap(holidays))
      const entries = []
      ;(Array.isArray(leaves) ? leaves : []).forEach((leave) => {
        if (leave?.status !== 'approved') return
        const startKey = String(leave.start_date || '').slice(0, 10)
        const endKey = String(leave.end_date || '').slice(0, 10)
        expandDateRangeKeys(startKey, endKey).forEach((dateKey) => {
          entries.push({
            dateKey,
            userId: leave.user_id,
            label: LEAVE_TYPE_LABELS[leave.leave_type] || 'Approved Leave'
          })
        })
      })
      setLeaveEntries(entries)
    } catch (err) {
      console.warn('Excused-day context unavailable:', err?.message || err)
    }
  }

  useEffect(() => {
    if (!profile) return
    const handleSynced = () => fetchAttendance()
    window.addEventListener('attendance-synced', handleSynced)
    return () => window.removeEventListener('attendance-synced', handleSynced)
  }, [profile, isAdmin])

  const fetchAttendance = async () => {
    try {
      setLoading(true)

      if (isAdmin) {
        // Fetch all staff profiles (use '*' so missing optional migration columns don't break fetch)
        const { data: profData, error: profErr } = await supabase
          .from('profiles')
          .select('*')
          .eq('role', 'user')
          .order('full_name', { ascending: true })

        if (profErr) throw profErr
        setStaffProfiles(profData || [])

        // Fetch all attendance records
        const { data: recData, error: recErr } = await supabase
          .from('attendance_records')
          .select('*')
          .order('time_in', { ascending: false })

        if (recErr) throw recErr
        setAttendance(recData || [])
        cacheAttendanceList('admin_all', recData || [])
      } else {
        // Fetch current user's attendance records
        const { data, error } = await supabase
          .from('attendance_records')
          .select('*')
          .eq('user_id', profile.id)
          .order('time_in', { ascending: false })

        if (error) throw error
        setAttendance(data || [])
        cacheAttendanceList(`user_${profile.id}`, data || [])
      }
    } catch (error) {
      console.error('Error fetching attendance:', error)
      const cached = getCachedAttendanceList(isAdmin ? 'admin_all' : `user_${profile?.id}`)
      if (cached) setAttendance(cached)
    } finally {
      setLoading(false)
    }
  }

  // Group raw attendance records by calendar date (Morning vs Afternoon)
  const groupedDays = useMemo(() => {
    const groups = {}
    const profileMap = new Map(staffProfiles.map(p => [p.id, p]))

    attendance.forEach((record) => {
      if (!record.time_in) return

      const dateObj = new Date(record.time_in)
      const dateKey = dateObj.toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' }) // 'YYYY-MM-DD'

      const recordUser = isAdmin ? profileMap.get(record.user_id) : profile
      // Skip if record belongs to an admin
      if (isAdmin && recordUser?.role === 'admin') return

      const groupKey = isAdmin ? `${dateKey}_${record.user_id}` : dateKey

      if (!groups[groupKey]) {
        groups[groupKey] = {
          groupKey,
          user_id: record.user_id,
          user: recordUser || { full_name: 'Unknown Staff', email: '' },
          dateKey,
          dateObj,
          morningRecord: null,
          afternoonRecord: null,
          nightRecord: null,
          records: []
        }
      }

      groups[groupKey].records.push(record)

      const sched = normalizeSchedule(recordUser?.work_schedule)
      const session = classifyRecordSession(record, sched)

      if (session === 'MORNING') {
        if (!groups[groupKey].morningRecord || new Date(record.time_in) < new Date(groups[groupKey].morningRecord.time_in)) {
          groups[groupKey].morningRecord = record
        }
      } else if (session === 'NIGHT') {
        if (!groups[groupKey].nightRecord || new Date(record.time_in) < new Date(groups[groupKey].nightRecord.time_in)) {
          groups[groupKey].nightRecord = record
        }
      } else {
        if (!groups[groupKey].afternoonRecord || new Date(record.time_in) < new Date(groups[groupKey].afternoonRecord.time_in)) {
          groups[groupKey].afternoonRecord = record
        }
      }
    })

    return Object.values(groups).map((day) => {
      let morningHours = 0
      let afternoonHours = 0
      let nightHours = 0

      if (day.morningRecord?.time_in && day.morningRecord?.time_out) {
        morningHours = (new Date(day.morningRecord.time_out) - new Date(day.morningRecord.time_in)) / (1000 * 60 * 60)
      }

      if (day.afternoonRecord?.time_in && day.afternoonRecord?.time_out) {
        afternoonHours = (new Date(day.afternoonRecord.time_out) - new Date(day.afternoonRecord.time_in)) / (1000 * 60 * 60)
      }

      if (day.nightRecord?.time_in && day.nightRecord?.time_out) {
        nightHours = (new Date(day.nightRecord.time_out) - new Date(day.nightRecord.time_in)) / (1000 * 60 * 60)
      }

      const totalHours = morningHours + afternoonHours + nightHours
      const daySched = normalizeSchedule(day.user?.work_schedule)

      // Excused-day label first (holiday wins over leave when both apply)
      let excusedLabel = null
      const holiday = holidayMap[day.dateKey]
      if (holiday) {
        excusedLabel = `Holiday: ${holiday.name}`
      } else {
        const leaveEntry = leaveEntries.find(
          e => e.dateKey === day.dateKey && (!isAdmin || e.userId === day.user_id)
        )
        if (leaveEntry) excusedLabel = leaveEntry.label
      }

      const { status, statusLabel, late } = computeDayAttendanceStatus(day, daySched)
      const shortfall = computeDayShortfall(day, daySched, { excused: Boolean(excusedLabel) })
      const hasLateArrival =
        late || shortfall.lateMinutes > 0 ||
        [day.morningRecord, day.afternoonRecord, day.nightRecord]
          .filter(Boolean)
          .some(r => isRecordLate(r, daySched))
      const hasCorrection = Array.isArray(day.records) && day.records.some(r => r.is_corrected)

      return {
        ...day,
        morningHours,
        afternoonHours,
        nightHours,
        totalHours: totalHours > 0 ? totalHours : 0,
        status,
        statusLabel,
        isLate: hasLateArrival,
        lateMinutes: shortfall.lateMinutes,
        undertimeMinutes: shortfall.totalMinutes,
        expectedWorkMinutes: shortfall.expectedMinutes,
        missingShifts: shortfall.missingSessions,
        hasCorrection,
        excusedLabel,
        formattedDate: day.dateObj.toLocaleDateString('en-US', {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
          year: 'numeric',
          timeZone: 'Asia/Manila'
        })
      }
    })
  }, [attendance, staffProfiles, isAdmin, profile, holidayMap, leaveEntries])

  // Filtered and sorted days
  const filteredDays = useMemo(() => {
    let result = [...groupedDays]

    // Admin staff filter
    if (isAdmin && selectedStaffFilter !== 'all') {
      result = result.filter(day => day.user_id === selectedStaffFilter)
    }

    // Status filter (primary status plus late / undertime / corrected qualifiers)
    if (statusFilter === 'late') {
      result = result.filter(day => day.isLate)
    } else if (statusFilter === 'undertime') {
      result = result.filter(day => (day.undertimeMinutes || 0) > 0)
    } else if (statusFilter === 'corrected') {
      result = result.filter(day => day.hasCorrection)
    } else if (statusFilter === 'completed-full') {
      result = result.filter(day => day.status === 'completed' && day.statusLabel === 'Full Day')
    } else if (statusFilter === 'completed-partial') {
      result = result.filter(day => day.status === 'completed' && day.statusLabel !== 'Full Day')
    } else if (statusFilter !== 'all') {
      result = result.filter(day => day.status === statusFilter)
    }

    // Search filter
    if (searchTerm) {
      const q = searchTerm.toLowerCase()
      result = result.filter(day => {
        const dateMatch = day.formattedDate.toLowerCase().includes(q)
        const staffMatch = isAdmin && (
          day.user?.full_name?.toLowerCase().includes(q) ||
          day.user?.email?.toLowerCase().includes(q) ||
          day.user?.department?.toLowerCase().includes(q) ||
          day.user?.position?.toLowerCase().includes(q)
        )
        return dateMatch || staffMatch
      })
    }

    // Date range filter
    if (startDate && endDate) {
      const start = new Date(startDate)
      const end = new Date(endDate)
      end.setHours(23, 59, 59)

      result = result.filter(day => {
        return day.dateObj >= start && day.dateObj <= end
      })
    }

    // Sort order
    result.sort((a, b) => {
      const timeA = a.dateObj.getTime()
      const timeB = b.dateObj.getTime()
      return sortOrder === 'asc' ? timeA - timeB : timeB - timeA
    })

    return result
  }, [groupedDays, statusFilter, searchTerm, startDate, endDate, sortOrder, isAdmin, selectedStaffFilter])

  // Overview statistics
  const stats = useMemo(() => {
    const totalDays = filteredDays.length
    const totalHours = filteredDays.reduce((acc, d) => acc + d.totalHours, 0)
    const completedDays = filteredDays.filter(d => d.status === 'completed').length
    const attendanceRate = totalDays > 0 ? Math.round((completedDays / totalDays) * 100) : 0
    const avgDailyHours = totalDays > 0 ? (totalHours / totalDays).toFixed(1) : 0

    return {
      totalDays,
      totalHours: totalHours.toFixed(1),
      attendanceRate,
      avgDailyHours,
      lateDays: filteredDays.filter(d => d.isLate).length,
      undertimeDays: filteredDays.filter(d => (d.undertimeMinutes || 0) > 0).length
    }
  }, [filteredDays])

  // DTR PDF Generator
  const handleDownloadDTR = async () => {
    try {
      setGeneratingPDF(true)

      let targetUser = profile

      if (isAdmin) {
        if (selectedStaffFilter === 'all') {
          flash('Please select a specific employee from the "Filter by Staff" dropdown to generate their Civil Service Form 48 (DTR).', 'error')
          setGeneratingPDF(false)
          return
        }
        targetUser = staffProfiles.find(p => p.id === selectedStaffFilter)
      }

      if (isAdmin && (!dtrInChargeName.trim() || !dtrInChargePosition.trim())) {
        flash('Enter the Official-in-Charge name and their position before downloading the DTR.', 'error')
        setGeneratingPDF(false)
        return
      }

      if (!targetUser) {
        flash('Employee profile not found.', 'error')
        setGeneratingPDF(false)
        return
      }

      const userRecords = attendance.filter(r => r.user_id === targetUser.id)
      const start = new Date(startDate)
      const end = new Date(endDate)
      end.setHours(23, 59, 59)

      const filteredAttendance = userRecords.filter(record => {
        const recordDate = new Date(record.time_in)
        return recordDate >= start && recordDate <= end
      })

      if (filteredAttendance.length === 0) {
        flash(`No attendance records found for ${targetUser.full_name} in the selected date range.`, 'error')
        setGeneratingPDF(false)
        return
      }

      generateDTRPDF(
        targetUser,
        filteredAttendance,
        startDate,
        endDate,
        isAdmin
          ? {
              regularDays: dtrRegularDays,
              saturdays: dtrSaturdays,
              inChargeName: dtrInChargeName,
              inChargePosition: dtrInChargePosition
            }
          : {}
      )
    } catch (error) {
      console.error('Error generating PDF:', error)
      flash('Error generating PDF. Please try again.', 'error')
    } finally {
      setGeneratingPDF(false)
    }
  }

  const setPresetRange = (days) => {
    const end = new Date()
    const start = new Date()
    start.setDate(start.getDate() - days)
    setStartDate(start.toISOString().split('T')[0])
    setEndDate(end.toISOString().split('T')[0])
  }

  const handleExportCSV = () => {
    if (filteredDays.length === 0) {
      flash('No attendance records to export.', 'error')
      return
    }

    const generatedAt = new Date().toLocaleString('en-US', {
      month: 'short', day: 'numeric', year: 'numeric',
      hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Manila'
    })
    const periodLabel = startDate && endDate ? `${startDate} to ${endDate}` : 'All Dates'
    const grandTotalHours = filteredDays.reduce((sum, d) => sum + (d.totalHours || 0), 0)

    const columns = [
      { header: '#', width: 36, align: 'Center', type: 'Number' },
      { header: 'EMPLOYEE NAME', width: 155, align: 'Left' },
      { header: 'DEPARTMENT / OFFICE', width: 135, align: 'Left' },
      { header: 'POSITION', width: 125, align: 'Left' },
      { header: 'DATE', width: 105, align: 'Center' },
      { header: 'MORNING IN', width: 80, align: 'Center' },
      { header: 'MORNING OUT', width: 80, align: 'Center' },
      { header: 'AFTERNOON IN', width: 85, align: 'Center' },
      { header: 'AFTERNOON OUT', width: 85, align: 'Center' },
      { header: 'NIGHT IN', width: 75, align: 'Center' },
      { header: 'NIGHT OUT', width: 75, align: 'Center' },
      { header: 'TOTAL HRS', width: 72, align: 'Center', type: 'Number' },
      { header: 'STATUS', width: 110, align: 'Center' },
      { header: 'IN / OUT LOCATION', width: 185, align: 'Left' }
    ]

    const rows = filteredDays.map((day, idx) => {
      const amInLoc = day.morningRecord?.time_in_location || ''
      const pmOutLoc = day.afternoonRecord?.time_out_location || day.morningRecord?.time_out_location || ''
      const locSummary = [amInLoc, pmOutLoc].filter(Boolean).join(' / ') || 'On-Site / Hardware'
      const statusParts = [day.statusLabel || day.status || '']
      if (day.isLate) statusParts.push(`Late Arrival${day.lateMinutes > 0 ? ` (${Math.floor(day.lateMinutes / 60)}h ${day.lateMinutes % 60}m)` : ''}`)
      if ((day.undertimeMinutes || 0) > 0) {
        const undParts = []
        if (day.undertimeMinutes >= 60) undParts.push(`${Math.floor(day.undertimeMinutes / 60)}h`)
        undParts.push(`${day.undertimeMinutes % 60}m`)
        let undText = `Undertime ${undParts.join(' ')}`
        if (Array.isArray(day.missingShifts) && day.missingShifts.length > 0) {
          undText += ` (incl. ${day.missingShifts.join(' + ')} not scanned)`
        }
        statusParts.push(undText)
      }
      if (day.hasCorrection) statusParts.push('Corrected')
      if (day.excusedLabel) statusParts.push(day.excusedLabel)
      const statusText = statusParts.filter(Boolean).join(' — ')
      const statusStyle = day.status === 'incomplete' ? 'warn' : day.isLate ? 'warn' : day.status === 'completed' ? 'good' : 'info'

      return [
        idx + 1,
        day.user?.full_name || 'Staff',
        day.user?.department || 'N/A',
        day.user?.position || 'N/A',
        day.formattedDate || day.dateKey || '',
        formatTime(day.morningRecord?.time_in),
        formatTime(day.morningRecord?.time_out),
        formatTime(day.afternoonRecord?.time_in),
        formatTime(day.afternoonRecord?.time_out),
        formatTime(day.nightRecord?.time_in),
        formatTime(day.nightRecord?.time_out),
        Number((day.totalHours || 0).toFixed(2)),
        { value: statusText, style: statusStyle },
        locSummary
      ]
    })

    const summaryRow = [
      '',
      'TOTAL / SUMMARY',
      '',
      '',
      `${filteredDays.length} Record(s)`,
      '', '', '', '', '', '',
      { value: Number(grandTotalHours.toFixed(2)), type: 'Number' },
      'COMPLETE',
      ''
    ]

    const fileSuffix = startDate && endDate ? `${startDate}_to_${endDate}` : new Date().toISOString().split('T')[0]
    downloadStyledExcel({
      fileName: `Malimono_Attendance_Report_${fileSuffix}.xls`,
      sheetName: 'Attendance Logs',
      subtitle: 'OFFICIAL STAFF ATTENDANCE REPORT',
      metaItems: [
        { label: 'Generated (PHT):', value: generatedAt },
        { label: 'Period:', value: periodLabel },
        { label: 'Total Records:', value: String(filteredDays.length) }
      ],
      columns,
      rows,
      summaryRow
    })
  }

  const formatTime = (dateString) => {
    if (!dateString) return '--:--'
    return new Date(dateString).toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZone: 'Asia/Manila'
    })
  }

  const renderTimeWithLocation = (timeStr, record, isTimeIn = true) => {
    if (!timeStr) return <span className="text-gray-400">--:--</span>

    const locName = isTimeIn ? record?.time_in_location : record?.time_out_location
    const lat = isTimeIn ? record?.time_in_latitude : record?.time_out_latitude
    const lng = isTimeIn ? record?.time_in_longitude : record?.time_out_longitude
    const hasCoords = lat !== null && lat !== undefined && lng !== null && lng !== undefined
    const displayLoc = locName || (hasCoords ? `${Number(lat).toFixed(4)}, ${Number(lng).toFixed(4)}` : null)

    return (
      <div className="flex flex-col items-center">
        <span className={isTimeIn ? 'text-emerald-700 font-bold' : 'text-blue-700 font-bold'}>
          {formatTime(timeStr)}
        </span>
        {displayLoc && (
          hasCoords ? (
            <a
              href={`https://www.google.com/maps?q=${lat},${lng}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-0.5 mt-1 text-[10px] text-emerald-800 hover:text-emerald-950 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-1.5 py-0.5 rounded transition-colors max-w-[88px] sm:max-w-[110px] truncate shadow-2xs font-normal"
              title={`${displayLoc} (Click to open map)`}
              onClick={(e) => e.stopPropagation()}
            >
              <MapPin className="w-2.5 h-2.5 flex-shrink-0 text-emerald-600" />
              <span className="truncate">{displayLoc}</span>
            </a>
          ) : (
            <span
              className="inline-flex items-center gap-0.5 mt-1 text-[10px] text-gray-600 bg-gray-100 px-1.5 py-0.5 rounded max-w-[88px] sm:max-w-[110px] truncate font-normal"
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

  const getDayStatusBadge = (day) => {
    const chips = []

    if (day.status === 'in-progress') {
      chips.push(
        <span key="base" className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded text-xs font-semibold text-blue-800 bg-blue-50 border border-blue-200">
          <ClockIcon className="w-3 h-3" /> In Progress
        </span>
      )
    } else if (day.status === 'incomplete') {
      chips.push(
        <span key="base" className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200">
          <AlertCircle className="w-3 h-3" /> {day.statusLabel}
        </span>
      )
    } else if (day.statusLabel === 'Full Day') {
      chips.push(
        <span key="base" className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200">
          <CheckCircle className="w-3 h-3" /> Full Day{day.isLate ? ' (Late)' : ''}
        </span>
      )
    } else {
      chips.push(
        <span key="base" className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded text-xs font-semibold text-purple-800 bg-purple-50 border border-purple-200">
          <CheckCircle className="w-3 h-3" /> {day.statusLabel}
        </span>
      )
    }

    if (day.isLate && day.statusLabel !== 'Full Day') {
      chips.push(
        <span
          key="late"
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-200"
          title="Arrived after the scheduled shift start (15-minute grace already applied)"
        >
          <TrendingUp className="w-3 h-3" />
          Late Arrival{day.lateMinutes > 0 ? ` (${Math.floor(day.lateMinutes / 60) > 0 ? `${Math.floor(day.lateMinutes / 60)}h ` : ''}${day.lateMinutes % 60}m past start)` : ''}
        </span>
      )
    }

    if ((day.undertimeMinutes || 0) > 0) {
      const uH = Math.floor(day.undertimeMinutes / 60)
      const uM = day.undertimeMinutes % 60
      const missingNote = Array.isArray(day.missingShifts) && day.missingShifts.length > 0
        ? ` — includes ${day.missingShifts.join(' + ')} shift${day.missingShifts.length > 1 ? 's' : ''} with no scan`
        : ''
      chips.push(
        <span
          key="undertime"
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold text-orange-800 bg-orange-50 border border-orange-200"
          title={`Shortfall = scheduled shift minutes (${Math.floor((day.expectedWorkMinutes || 0) / 60)}h) minus minutes actually worked. Late starts, early departures, and unscanned shifts all count toward it; the lunch break is never treated as work time.`}
        >
          <ClockIcon className="w-3 h-3" />
          Undertime {uH > 0 ? `${uH}h ` : ''}{uM}m{missingNote}
        </span>
      )
    }

    if (day.hasCorrection) {
      chips.push(
        <span key="corrected" className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-200">
          <FileEdit className="w-3 h-3" /> Corrected
        </span>
      )
    }

    if (day.excusedLabel) {
      chips.push(
        <span key="excused" className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold text-teal-800 bg-teal-50 border border-teal-200">
          {day.excusedLabel}
        </span>
      )
    }

    return <span className="inline-flex flex-col items-start gap-1">{chips}</span>
  }

  const paginatedData = filteredDays.slice(
    (currentPage - 1) * itemsPerPage,
    currentPage * itemsPerPage
  )

  const totalPages = Math.ceil(filteredDays.length / itemsPerPage)

  return (
    <div className="space-y-6 sm:space-y-8 animate-fade-in">
      {/* Header */}
      <div>
        <div className="flex items-center gap-2">
          {isAdmin && (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded text-[11px] font-bold bg-purple-100 text-purple-800 border border-purple-200 uppercase tracking-wider">
              <Shield size={12} /> Admin Mode
            </span>
          )}
        </div>
        <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 tracking-tight mt-1">
          {isAdmin ? 'Staff Attendance History' : 'My Attendance History'}
        </h1>
        <p className="text-xs sm:text-sm text-gray-500 mt-1">
          {isAdmin
            ? 'Overall municipality staff attendance records with Morning (AM) and Afternoon (PM) sessions'
            : 'Daily Morning & Afternoon attendance records with Philippine Standard Time'}
        </p>
      </div>

      {notice.text && (
        <div className={`flex items-center gap-2.5 p-3 rounded-md text-xs sm:text-sm font-semibold ${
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

      {/* Stats Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="ui-card px-4 py-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 truncate">
              {isAdmin ? 'Total Daily Records' : 'Logged Days'}
            </p>
            <p className="text-xl sm:text-2xl font-bold text-slate-900 tabular-nums leading-tight mt-0.5">{stats.totalDays}</p>
          </div>
          <div className="w-9 h-9 rounded-control bg-primary-50 border border-primary-100 text-primary-700 flex items-center justify-center shrink-0">
            <Calendar className="w-4 h-4" />
          </div>
        </div>

        <div className="ui-card px-4 py-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 truncate">
              Total Hours Logged
            </p>
            <p className="text-xl sm:text-2xl font-bold text-slate-900 tabular-nums leading-tight mt-0.5">{stats.totalHours}h</p>
          </div>
          <div className="w-9 h-9 rounded-control bg-slate-100 border border-slate-200 text-slate-700 flex items-center justify-center shrink-0">
            <Clock className="w-4 h-4" />
          </div>
        </div>

        <div className="ui-card px-4 py-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 truncate">
              Completion Rate
            </p>
            <p className="text-xl sm:text-2xl font-bold text-slate-900 tabular-nums leading-tight mt-0.5">{stats.attendanceRate}%</p>
            <p className="text-[11px] text-slate-500 mt-0.5 truncate">
              {stats.lateDays} late · {stats.undertimeDays} undertime
            </p>
          </div>
          <div className="w-9 h-9 rounded-control bg-emerald-50 border border-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
            <CheckCircle className="w-4 h-4" />
          </div>
        </div>

        <div className="ui-card px-4 py-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 truncate">
              Avg Hours Per Day
            </p>
            <p className="text-xl sm:text-2xl font-bold text-slate-900 tabular-nums leading-tight mt-0.5">{stats.avgDailyHours}h</p>
          </div>
          <div className="w-9 h-9 rounded-control bg-amber-50 border border-amber-100 text-amber-700 flex items-center justify-center shrink-0">
            <TrendingUp className="w-4 h-4" />
          </div>
        </div>
      </div>

      {/* Download DTR Section */}
      <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-5 sm:p-6">
        <h2 className="text-lg sm:text-xl font-bold text-gray-900 mb-4 tracking-tight">
          Download DTR Form 48 (Civil Service Standard)
        </h2>
        <div className="flex flex-wrap gap-4 items-end">
          {/* Admin Employee Selector */}
          {isAdmin && (
            <div className="flex-1 min-w-[220px]">
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                Select Staff for DTR
              </label>
              <select
                value={selectedStaffFilter}
                onChange={(e) => {
                  setSelectedStaffFilter(e.target.value)
                  setCurrentPage(1)
                }}
                className="w-full px-3.5 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-500 focus:border-transparent text-sm font-medium"
              >
                <option value="all">-- Select an Employee to Generate DTR --</option>
                {staffProfiles.map((staff) => (
                  <option key={staff.id} value={staff.id}>
                    {staff.full_name} ({staff.email})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex-1 min-w-[180px]">
            <label className="block text-xs font-semibold text-gray-700 mb-1.5">Start Date</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full px-3.5 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-500 focus:border-transparent text-sm"
            />
          </div>

          <div className="flex-1 min-w-[180px]">
            <label className="block text-xs font-semibold text-gray-700 mb-1.5">End Date</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full px-3.5 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-500 focus:border-transparent text-sm"
            />
          </div>

          {isAdmin && (
            <div className="w-full grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end border-t border-gray-100 pt-4 mt-1">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1.5">Regular Days (official hours)</label>
                <input
                  type="text"
                  value={dtrRegularDays}
                  onChange={(e) => setDtrRegularDays(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-500 focus:border-transparent text-sm"
                  placeholder="e.g. 8:00AM-12:00PM; 1:00-5:00PM"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1.5">Saturdays</label>
                <input
                  type="text"
                  value={dtrSaturdays}
                  onChange={(e) => setDtrSaturdays(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-500 focus:border-transparent text-sm"
                  placeholder="Leave blank if none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                  Official-in-Charge Name <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  value={dtrInChargeName}
                  onChange={(e) => setDtrInChargeName(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-500 focus:border-transparent text-sm"
                  placeholder="e.g. Clifford Epis"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                  In-Charge Position / Designation <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  value={dtrInChargePosition}
                  onChange={(e) => setDtrInChargePosition(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-500 focus:border-transparent text-sm"
                  placeholder="e.g. HR Manager"
                />
              </div>
            </div>
          )}

          <button
            onClick={handleDownloadDTR}
            disabled={generatingPDF || !startDate || !endDate}
            className="flex items-center gap-2 bg-primary-600 text-white px-5 py-2.5 rounded-md font-bold text-xs sm:text-sm hover:bg-primary-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed shadow-sm"
          >
            <Download className="w-4 h-4" />
            {generatingPDF ? 'Generating...' : 'DOWNLOAD DTR (PDF)'}
          </button>

          <button
            onClick={handleExportCSV}
            disabled={filteredDays.length === 0}
            className="ui-btn ui-btn-success"
            title="Export all filtered attendance records to styled Excel (.xls) report"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Export All (Excel)</span>
            <span className="px-1.5 py-0.5 rounded bg-white/20 text-[11px] font-semibold tabular-nums">
              {filteredDays.length}
            </span>
          </button>
        </div>
      </div>

      {/* Filters Section */}
      <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row gap-4 items-start lg:items-center justify-between">
          <div className="flex flex-wrap gap-3 flex-1 w-full">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-gray-400" />
              <input
                type="text"
                placeholder={isAdmin ? "Search by staff name or date..." : "Search by date (e.g. Nov 21)..."}
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value)
                  setCurrentPage(1)
                }}
                className="w-full pl-9 pr-3.5 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-500 focus:border-transparent text-sm"
              />
            </div>

            {/* Filter by Staff (Admin only) */}
            {isAdmin && (
              <select
                value={selectedStaffFilter}
                onChange={(e) => {
                  setSelectedStaffFilter(e.target.value)
                  setCurrentPage(1)
                }}
                className="px-3.5 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-500 focus:border-transparent text-sm font-medium"
              >
                <option value="all">All Staff Members ({staffProfiles.length})</option>
                {staffProfiles.map((staff) => (
                  <option key={staff.id} value={staff.id}>
                    {staff.full_name}
                  </option>
                ))}
              </select>
            )}

            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value)
                setCurrentPage(1)
              }}
              className="px-3.5 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-500 focus:border-transparent text-sm"
            >
              <option value="all">All Status</option>
              <option value="completed-full">Completed — Full Day</option>
              <option value="completed-partial">Completed — Partial Day</option>
              <option value="late">Late Arrival (any session)</option>
              <option value="undertime">With Undertime</option>
              <option value="in-progress">In Progress (today)</option>
              <option value="incomplete">Incomplete / Missing Punch</option>
              <option value="corrected">Corrected by Admin</option>
            </select>

            <button
              onClick={() => setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc')}
              className="flex items-center gap-1.5 px-3.5 py-2 border border-gray-300 rounded-md hover:bg-gray-50 transition-colors text-sm font-medium"
            >
              <ChevronDown className={`w-4 h-4 transition-transform ${sortOrder === 'asc' ? 'rotate-180' : ''}`} />
              {sortOrder === 'asc' ? 'Oldest First' : 'Newest First'}
            </button>
          </div>

          <div className="flex gap-2">
            <button onClick={() => setPresetRange(7)} className="px-3 py-1 text-xs font-semibold bg-gray-100 hover:bg-gray-200 rounded-md transition-colors">This Week</button>
            <button onClick={() => setPresetRange(30)} className="px-3 py-1 text-xs font-semibold bg-gray-100 hover:bg-gray-200 rounded-md transition-colors">This Month</button>
            <button onClick={() => setPresetRange(90)} className="px-3 py-1 text-xs font-semibold bg-gray-100 hover:bg-gray-200 rounded-md transition-colors">Last 3 Months</button>
          </div>
        </div>
      </div>

      {/* Main Records Section */}
      <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-5 sm:p-6">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-2">
            <HistoryIcon className="w-5 h-5 text-primary-600" />
            <h2 className="text-lg font-semibold text-gray-900">
              Showing {filteredDays.length} attendance record{filteredDays.length !== 1 ? 's' : ''}
            </h2>
          </div>
        </div>

        {loading ? (
          <div className="space-y-4">
            {[...Array(5)].map((_, i) => (
              <div key={i} className="h-16 bg-gray-100 rounded-lg animate-pulse"></div>
            ))}
          </div>
        ) : filteredDays.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-gray-500">
            <AlertCircle className="w-16 h-16 mb-4 text-gray-300" />
            <p className="text-lg font-medium">No attendance records found</p>
            <p className="text-sm mt-2">
              {isAdmin
                ? 'Try adjusting your date range or staff filter'
                : 'Try adjusting your filters or scan your QR code to record attendance'}
            </p>
            {startDate && startDate === endDate && (() => {
              const holiday = holidayMap[startDate]
              const leaveEntry = leaveEntries.find(
                e => e.dateKey === startDate && (!isAdmin || e.userId === (selectedStaffFilter !== 'all' ? selectedStaffFilter : e.userId))
              )
              const weekday = new Date(`${startDate}T12:00:00+08:00`).getDay()
              if (holiday) {
                return (
                  <p className="text-xs mt-3 font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-md px-3 py-2">
                    {startDate} is a declared holiday — {holiday.name} ({holiday.label}). No attendance is required on this date.
                  </p>
                )
              }
              if (leaveEntry) {
                return (
                  <p className="text-xs mt-3 font-semibold text-teal-700 bg-teal-50 border border-teal-200 rounded-md px-3 py-2">
                    {startDate} is an approved {leaveEntry.label.toLowerCase()} day{isAdmin ? ' for the selected employee' : ''}. No attendance is required on this date.
                  </p>
                )
              }
              if (weekday === 0 || weekday === 6) {
                return (
                  <p className="text-xs mt-3 font-semibold text-gray-600 bg-gray-50 border border-gray-200 rounded-md px-3 py-2">
                    {startDate} falls on a weekend (rest day). No attendance is required on this date.
                  </p>
                )
              }
              return (
                <p className="text-xs mt-3 font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-md px-3 py-2">
                  No scans were recorded on {startDate}. This counts as an absence unless a leave request or correction is filed.
                </p>
              )
            })()}
            {!isAdmin && startDate && startDate === endDate && (
              <button
                onClick={() => setCorrectionDay({
                  dateKey: startDate,
                  formattedDate: new Date(`${startDate}T12:00:00+08:00`).toLocaleDateString('en-US', {
                    weekday: 'short',
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                    timeZone: 'Asia/Manila'
                  }),
                  records: []
                })}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-primary-600 hover:bg-primary-700 text-white text-xs font-bold transition-colors mt-4"
                title="File a correction request for this date, including sessions with no scan"
              >
                <FileEdit className="w-4 h-4" />
                REQUEST FIX FOR THIS DATE
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Desktop / Tablet Table View */}
            <div className="hidden sm:block overflow-x-auto">
              <table className={`border-collapse text-xs sm:text-sm ${isAdmin ? 'w-full' : 'w-full table-fixed'}`}>
                <thead>
                  <tr className="bg-primary-700 text-white text-xs">
                    {isAdmin && (
                      <th className="py-2.5 px-2 sm:px-3 font-bold text-left rounded-tl-lg" rowSpan={2}>
                        <div className="flex items-center gap-1.5">
                          <User className="w-4 h-4" /> Staff Member
                        </div>
                      </th>
                    )}
                    <th className={`py-2.5 px-2 sm:px-3 font-bold text-left ${!isAdmin ? 'rounded-tl-lg' : 'border-l border-white/20'}`} rowSpan={2}>
                      <div className="flex items-center gap-1.5">
                        <Calendar className="w-4 h-4" /> Date
                      </div>
                    </th>
                    <th className="py-2.5 px-3 font-bold text-center border-l border-white/20" colSpan={2}>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/20 uppercase tracking-wider text-[10px]">
                        <Sun className="w-3 h-3 text-amber-300" /> Morning (AM)
                      </span>
                    </th>
                    <th className="py-2.5 px-3 font-bold text-center border-l border-white/20" colSpan={2}>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/20 uppercase tracking-wider text-[10px]">
                        <Sunset className="w-3 h-3 text-orange-300" /> Afternoon (PM)
                      </span>
                    </th>
                    {filteredDays.some(d => d.nightRecord || d.user?.work_schedule?.night?.enabled) && (
                    <th className="py-2.5 px-3 font-bold text-center border-l border-white/20" colSpan={2}>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/20 uppercase tracking-wider text-[10px]">
                        <Moon className="w-3 h-3 text-indigo-200" /> Night Shift
                      </span>
                    </th>
                    )}
                    <th className="py-2.5 px-2 sm:px-3 font-bold text-center border-l border-white/20" rowSpan={2}>
                      Total Hours
                    </th>
                    <th className="py-2.5 px-2 sm:px-3 font-bold text-center border-l border-white/20 rounded-tr-lg" rowSpan={2}>
                      Status
                    </th>
                  </tr>
                  <tr className="bg-primary-800 text-white/90 text-[11px] font-semibold border-t border-primary-600/40">
                    <th className="py-1.5 px-1.5 sm:px-2.5 text-center border-l border-primary-700/50">Time In</th>
                    <th className="py-1.5 px-1.5 sm:px-2.5 text-center border-l border-primary-700/50">Time Out</th>
                    <th className="py-1.5 px-1.5 sm:px-2.5 text-center border-l border-primary-700/50">Time In</th>
                    <th className="py-1.5 px-1.5 sm:px-2.5 text-center border-l border-primary-700/50">Time Out</th>
                    {filteredDays.some(d => d.nightRecord || d.user?.work_schedule?.night?.enabled) && (
                      <>
                        <th className="py-1.5 px-1.5 sm:px-2.5 text-center border-l border-primary-700/50">Time In</th>
                        <th className="py-1.5 px-1.5 sm:px-2.5 text-center border-l border-primary-700/50">Time Out</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-sm">
                  {paginatedData.map((day, index) => (
                    <tr
                      key={day.groupKey || `${day.dateKey}_${day.user_id}`}
                      id={`day-row-${day.dateKey}`}
                      className={`hover:bg-gray-50 transition-colors animate-slide-up ${
                        highlightDateKey && day.dateKey === highlightDateKey
                          ? 'bg-primary-50/70 ring-2 ring-primary-300'
                          : ''
                      }`}
                      style={{ animationDelay: `${index * 40}ms` }}
                    >
                      {/* Admin Staff Column */}
                      {isAdmin && (
                        <td className="py-2.5 px-2 sm:px-3">
                          <div className="flex items-center gap-2.5">
                            <div className="w-7 h-7 rounded-full bg-primary-100 text-primary-700 font-bold flex items-center justify-center text-xs flex-shrink-0">
                              {day.user?.full_name ? day.user.full_name[0].toUpperCase() : 'U'}
                            </div>
                            <div>
                              <p className="font-bold text-gray-900 leading-tight">
                                {day.user?.full_name || 'Staff Member'}
                              </p>
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-gray-500 mt-0.5">
                                {day.user?.department && (
                                  <span className="font-semibold text-primary-700 bg-primary-50 px-1.5 py-0.2 rounded border border-primary-200/60">
                                    {day.user.department}
                                  </span>
                                )}
                                {day.user?.position && (
                                  <span className="text-gray-600 font-medium">
                                    • {day.user.position}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>
                      )}

                      <td className="py-2.5 px-2 sm:px-3 text-gray-900 font-semibold truncate">
                        {day.formattedDate}
                      </td>

                      {/* Morning AM */}
                      <td className="py-2.5 px-1.5 sm:px-2.5 text-center text-gray-700 font-medium border-l border-gray-100 bg-amber-50/20">
                        {renderTimeWithLocation(day.morningRecord?.time_in, day.morningRecord, true)}
                      </td>
                      <td className="py-2.5 px-1.5 sm:px-2.5 text-center text-gray-700 font-medium border-l border-gray-100 bg-amber-50/20">
                        {renderTimeWithLocation(day.morningRecord?.time_out, day.morningRecord, false)}
                      </td>

                      {/* Afternoon PM */}
                      <td className="py-2.5 px-1.5 sm:px-2.5 text-center text-gray-700 font-medium border-l border-gray-100 bg-blue-50/20">
                        {renderTimeWithLocation(day.afternoonRecord?.time_in, day.afternoonRecord, true)}
                      </td>
                      <td className="py-2.5 px-1.5 sm:px-2.5 text-center text-gray-700 font-medium border-l border-gray-100 bg-blue-50/20">
                        {renderTimeWithLocation(day.afternoonRecord?.time_out, day.afternoonRecord, false)}
                      </td>

                      {/* Night Shift (when any displayed staff uses night shift) */}
                      {filteredDays.some(d => d.nightRecord || d.user?.work_schedule?.night?.enabled) && (
                        <>
                          <td className="py-2.5 px-1.5 sm:px-2.5 text-center text-gray-700 font-medium border-l border-gray-100 bg-indigo-50/20">
                            {renderTimeWithLocation(day.nightRecord?.time_in, day.nightRecord, true)}
                          </td>
                          <td className="py-2.5 px-1.5 sm:px-2.5 text-center text-gray-700 font-medium border-l border-gray-100 bg-indigo-50/20">
                            {renderTimeWithLocation(day.nightRecord?.time_out, day.nightRecord, false)}
                          </td>
                        </>
                      )}

                      {/* Hours */}
                      <td className="py-2.5 px-2 sm:px-3 text-center font-bold text-gray-900 border-l border-gray-100">
                        {day.totalHours > 0 ? `${day.totalHours.toFixed(1)}h` : '--'}
                      </td>

                      {/* Status */}
                      <td className="py-2.5 px-2 sm:px-3 text-center border-l border-gray-100">
                        <div className="flex flex-col items-center gap-1.5">
                          {getDayStatusBadge(day)}
                          {!isAdmin && (
                            <button
                              onClick={() => setCorrectionDay(day)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 transition-colors"
                              title="Request a correction for this day's time records"
                            >
                              <FileEdit className="w-3 h-3" /> Request Fix
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Card View */}
            <div className="block sm:hidden space-y-3">
              {paginatedData.map((day, index) => (
                <div
                  key={day.groupKey || `${day.dateKey}_${day.user_id}`}
                  id={`day-row-${day.dateKey}-m`}
                  className={`bg-white border rounded-lg p-4 shadow-sm space-y-3 animate-slide-up ${
                    highlightDateKey && day.dateKey === highlightDateKey
                      ? 'border-primary-400 ring-2 ring-primary-300'
                      : 'border-gray-200'
                  }`}
                  style={{ animationDelay: `${index * 40}ms` }}
                >
                  {isAdmin && (
                    <div className="flex items-center gap-2.5 pb-2 border-b border-gray-100">
                      <div className="w-8 h-8 rounded-full bg-primary-100 text-primary-700 font-bold flex items-center justify-center text-xs flex-shrink-0">
                        {day.user?.full_name ? day.user.full_name[0].toUpperCase() : 'U'}
                      </div>
                      <div className="min-w-0">
                        <p className="font-bold text-gray-900 text-xs truncate">
                          {day.user?.full_name || 'Staff Member'}
                        </p>
                        <p className="text-[10px] text-gray-500 truncate">
                          {day.user?.department ? `${day.user.department} • ` : ''}{day.user?.position || day.user?.email}
                        </p>
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-between border-b border-gray-100 pb-2.5">
                    <div className="flex items-center gap-2">
                      <Calendar className="w-4 h-4 text-primary-600" />
                      <span className="font-bold text-gray-900 text-xs sm:text-sm">{day.formattedDate}</span>
                    </div>
                    {getDayStatusBadge(day)}
                    {!isAdmin && (
                      <button
                        onClick={() => setCorrectionDay(day)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 transition-colors"
                        title="Request a correction for this day's time records"
                      >
                        <FileEdit className="w-3 h-3" /> Fix
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs">
                    {/* Morning Box */}
                    <div className="bg-amber-50/60 border border-amber-200/60 rounded-md p-2.5">
                      <div className="flex items-center gap-1 text-amber-800 font-bold mb-1.5 text-[10px] uppercase tracking-wider">
                        <Sun className="w-3.5 h-3.5 text-amber-600" /> Morning (AM)
                      </div>
                      <div className="space-y-1.5 text-gray-700 text-[11px]">
                        <div>
                          <div className="flex justify-between items-center">
                            <span className="text-gray-400">In:</span>
                            <span className="font-bold text-gray-900">{formatTime(day.morningRecord?.time_in)}</span>
                          </div>
                          {(day.morningRecord?.time_in_location || day.morningRecord?.time_in_latitude) && (
                            <p className="text-[10px] text-emerald-700 flex items-center gap-0.5 truncate mt-0.5" title={day.morningRecord.time_in_location}>
                              <MapPin size={10} className="flex-shrink-0" />
                              <span className="truncate">{day.morningRecord.time_in_location || `${day.morningRecord.time_in_latitude}, ${day.morningRecord.time_in_longitude}`}</span>
                            </p>
                          )}
                        </div>
                        <div>
                          <div className="flex justify-between items-center">
                            <span className="text-gray-400">Out:</span>
                            <span className="font-bold text-gray-900">{formatTime(day.morningRecord?.time_out)}</span>
                          </div>
                          {(day.morningRecord?.time_out_location || day.morningRecord?.time_out_latitude) && (
                            <p className="text-[10px] text-blue-700 flex items-center gap-0.5 truncate mt-0.5" title={day.morningRecord.time_out_location}>
                              <MapPin size={10} className="flex-shrink-0" />
                              <span className="truncate">{day.morningRecord.time_out_location || `${day.morningRecord.time_out_latitude}, ${day.morningRecord.time_out_longitude}`}</span>
                            </p>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Afternoon Box */}
                    <div className="bg-blue-50/60 border border-blue-200/60 rounded-md p-2.5">
                      <div className="flex items-center gap-1 text-blue-800 font-bold mb-1.5 text-[10px] uppercase tracking-wider">
                        <Sunset className="w-3.5 h-3.5 text-blue-600" /> Afternoon (PM)
                      </div>
                      <div className="space-y-1.5 text-gray-700 text-[11px]">
                        <div>
                          <div className="flex justify-between items-center">
                            <span className="text-gray-400">In:</span>
                            <span className="font-bold text-gray-900">{formatTime(day.afternoonRecord?.time_in)}</span>
                          </div>
                          {(day.afternoonRecord?.time_in_location || day.afternoonRecord?.time_in_latitude) && (
                            <p className="text-[10px] text-emerald-700 flex items-center gap-0.5 truncate mt-0.5" title={day.afternoonRecord.time_in_location}>
                              <MapPin size={10} className="flex-shrink-0" />
                              <span className="truncate">{day.afternoonRecord.time_in_location || `${day.afternoonRecord.time_in_latitude}, ${day.afternoonRecord.time_in_longitude}`}</span>
                            </p>
                          )}
                        </div>
                        <div>
                          <div className="flex justify-between items-center">
                            <span className="text-gray-400">Out:</span>
                            <span className="font-bold text-gray-900">{formatTime(day.afternoonRecord?.time_out)}</span>
                          </div>
                          {(day.afternoonRecord?.time_out_location || day.afternoonRecord?.time_out_latitude) && (
                            <p className="text-[10px] text-blue-700 flex items-center gap-0.5 truncate mt-0.5" title={day.afternoonRecord.time_out_location}>
                              <MapPin size={10} className="flex-shrink-0" />
                              <span className="truncate">{day.afternoonRecord.time_out_location || `${day.afternoonRecord.time_out_latitude}, ${day.afternoonRecord.time_out_longitude}`}</span>
                            </p>
                          )}
                        </div>
                      </div>
                    </div>

                    {day.nightRecord && (
                      <div className="col-span-2 bg-indigo-50/60 border border-indigo-200/60 rounded-md p-2.5">
                        <div className="flex items-center gap-1 text-indigo-800 font-bold mb-1.5 text-[10px] uppercase tracking-wider">
                          <Moon className="w-3.5 h-3.5 text-indigo-600" /> Night Shift
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-gray-700 text-[11px]">
                          <div className="flex justify-between items-center">
                            <span className="text-gray-400">In:</span>
                            <span className="font-bold text-gray-900">{formatTime(day.nightRecord?.time_in)}</span>
                          </div>
                          <div className="flex justify-between items-center">
                            <span className="text-gray-400">Out:</span>
                            <span className="font-bold text-gray-900">{formatTime(day.nightRecord?.time_out)}</span>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-1 text-xs text-gray-500">
                    <span>Duration:</span>
                    <span className="font-bold text-primary-700">
                      {day.totalHours > 0 ? `${day.totalHours.toFixed(1)} hrs` : '--'}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {/* Pagination */}
            {totalPages > 1 && (
              <div className="flex items-center justify-between mt-6 pt-6 border-t border-gray-200">
                <p className="text-xs sm:text-sm text-gray-600">
                  Showing {(currentPage - 1) * itemsPerPage + 1} to {Math.min(currentPage * itemsPerPage, filteredDays.length)} of {filteredDays.length} records
                </p>
                <div className="flex gap-2">
                  <button
                    onClick={() => setCurrentPage(Math.max(1, currentPage - 1))}
                    disabled={currentPage === 1}
                    className="px-3.5 py-1.5 border border-gray-300 rounded-md hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors text-xs font-bold"
                  >
                    Previous
                  </button>
                  <button
                    onClick={() => setCurrentPage(Math.min(totalPages, currentPage + 1))}
                    disabled={currentPage === totalPages}
                    className="px-3.5 py-1.5 border border-gray-300 rounded-md hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors text-xs font-bold"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Staff attendance correction request modal */}
      {!isAdmin && correctionDay && (
        <CorrectionRequestModal
          day={correctionDay}
          onClose={() => setCorrectionDay(null)}
        />
      )}
    </div>
  )
}
