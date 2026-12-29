import { useEffect, useState, useMemo } from 'react'
import { createClient } from '@supabase/supabase-js'
import { useAuth } from '../contexts/AuthContext'
import { supabase } from '../lib/supabase'
import { generateDTRPDF } from '../utils/generateDTRPDF'
import { downloadStyledExcel } from '../utils/excelExport'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { PageHeader } from '../components/ui'
import {
  EMPLOYMENT_STATUS_OPTIONS,
  isContractEmploymentStatus,
  getEmploymentStatusBadgeClass,
  getContractStatusInfo,
} from '../utils/employmentStatus'
import { fetchDepartments, fetchDepartmentByName } from '../utils/departments'
import {
  SCHEDULE_PRESETS,
  normalizeSchedule,
  getScheduleBadgeText,
  buildOfficialHoursLabel,
  classifyRecordSession,
  getScheduleSlots,
  computeDayAttendanceStatus
} from '../utils/scheduleUtils'
import {
  Users, Search, User, Mail, Calendar, Clock, Download,
  CheckCircle, AlertCircle, TrendingUp, FileText, Building2,
  Phone, ArrowLeft, Clock as ClockIcon, UserCheck, Hourglass,
  Sun, Sunset, Moon, Trash2, Edit3, FileSpreadsheet, X, CheckSquare, Square,
  MapPin, Shield, UserPlus, KeyRound
} from 'lucide-react'

export function Admin() {
  const { profile: adminProfile } = useAuth()
  const [employees, setEmployees] = useState([])
  const [loadingEmployees, setLoadingEmployees] = useState(true)
  const [searchTerm, setSearchTerm] = useState('')
  const [employmentFilter, setEmploymentFilter] = useState('all')
  const [selectedEmployee, setSelectedEmployee] = useState(null)
  const [selectedIds, setSelectedIds] = useState([])
  const [bulkEmploymentStatus, setBulkEmploymentStatus] = useState('')
  const [savingBulkStatus, setSavingBulkStatus] = useState(false)

  // Quick edit Department / Position / Employment Status / Contract End Date / Work Schedule modal
  const [editingEmp, setEditingEmp] = useState(null)
  const [editDept, setEditDept] = useState('')
  const [editPos, setEditPos] = useState('')
  const [editEmploymentStatus, setEditEmploymentStatus] = useState('')
  const [editContractEndDate, setEditContractEndDate] = useState('')
  const [editSchedule, setEditSchedule] = useState(() => normalizeSchedule(null))
  const [savingEdit, setSavingEdit] = useState(false)

  const [employeeRecords, setEmployeeRecords] = useState([])
  const [loadingRecords, setLoadingRecords] = useState(false)
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [generatingPDF, setGeneratingPDF] = useState(false)
  const [currentPage, setCurrentPage] = useState(1)
  const itemsPerPage = 10
  const [confirmReq, setConfirmReq] = useState(null)
  const [notice, setNotice] = useState({ type: '', text: '' })

  const flash = (text, type = 'success') => {
    setNotice({ type, text })
    setTimeout(() => setNotice({ type: '', text: '' }), 5000)
  }

  // DTR in-charge details auto-resolved from the employee's department
  const [deptInChargeCache, setDeptInChargeCache] = useState({})

  // Direct administrator account creation (admin page only)
  const [departmentsList, setDepartmentsList] = useState([])
  const [adminFormOpen, setAdminFormOpen] = useState(false)
  const [creatingAdmin, setCreatingAdmin] = useState(false)
  const [adminForm, setAdminForm] = useState({
    fullName: '',
    email: '',
    password: '',
    department: '',
    position: ''
  })

  useEffect(() => {
    fetchEmployees()
    fetchDepartments().then(list => setDepartmentsList(list))
  }, [])

  useEffect(() => {
    if (selectedEmployee) {
      fetchEmployeeRecords(selectedEmployee.id)
    }
  }, [selectedEmployee])

  const fetchEmployees = async () => {
    try {
      setLoadingEmployees(true)
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .order('full_name', { ascending: true })

      if (error) throw error
      setEmployees(data || [])
    } catch (error) {
      console.error('Error fetching employees:', error)
    } finally {
      setLoadingEmployees(false)
    }
  }

  // Creates a brand-new administrator: signs the auth user up through a
  // throwaway client (so your own admin session is never replaced), then
  // inserts the profile row directly as role=admin / status=approved.
  const handleCreateAdminAccount = async (e) => {
    e.preventDefault()
    const fullName = adminForm.fullName.trim()
    const email = adminForm.email.trim().toLowerCase()
    const password = adminForm.password

    if (!fullName || !email || !password) {
      flash('Full name, email, and a temporary password are required.', 'error')
      return
    }
    if (password.length < 6) {
      flash('Temporary password must be at least 6 characters.', 'error')
      return
    }

    setCreatingAdmin(true)
    let tempClient = null
    try {
      tempClient = createClient(
        import.meta.env.VITE_SUPABASE_URL,
        import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
        { auth: { persistSession: false, autoRefreshToken: false } }
      )

      const { data: signUpData, error: signUpError } = await tempClient.auth.signUp({
        email,
        password
      })
      if (signUpError) throw signUpError
      if (!signUpData?.user?.id) throw new Error('Supabase did not return the new user id')

      const qrToken = Array.from(crypto.getRandomValues(new Uint8Array(32)))
        .map(b => b.toString(16).padStart(2, '0'))
        .join('')

      const profilePayload = {
        id: signUpData.user.id,
        full_name: fullName,
        email,
        role: 'admin',
        status: 'approved',
        qr_token: qrToken,
        department: adminForm.department.trim(),
        position: adminForm.position.trim(),
        gender: '',
        phone: '',
        address: ''
      }

      let { error: profileError } = await supabase.from('profiles').insert(profilePayload)
      if (profileError) {
        // Retry without optional columns in case legacy columns are missing
        if (profileError.code === 'PGRST204' || String(profileError.message).includes('column')) {
          const fallback = await supabase.from('profiles').insert({
            id: signUpData.user.id,
            full_name: fullName,
            email,
            role: 'admin',
            status: 'approved',
            qr_token: qrToken
          })
          profileError = fallback.error
        }
      }
      if (profileError) throw profileError

      setAdminForm({ fullName: '', email: '', password: '', department: '', position: '' })
      setAdminFormOpen(false)
      await fetchEmployees()
      flash(`Administrator "${fullName}" created. Share the temporary password — they can sign in and change it from their Profile page.`)
    } catch (err) {
      console.error('Create admin failed:', err)
      const msg = String(err?.message || err || '')
      if (msg.toLowerCase().includes('already been registered') || msg.toLowerCase().includes('already exists')) {
        flash('That email is already registered. Use a different email address.', 'error')
      } else {
        flash('Failed to create admin account: ' + (msg || 'unknown error'), 'error')
      }
    } finally {
      try { if (tempClient) await tempClient.auth.signOut() } catch { /* ignore */ }
      setCreatingAdmin(false)
    }
  }

  const approveEmployee = async (emp, e) => {
    e.stopPropagation()
    try {
      const { error } = await supabase
        .from('profiles')
        .update({ status: 'approved' })
        .eq('id', emp.id)
      if (error) throw error
      setEmployees(prev => prev.map(p => p.id === emp.id ? { ...p, status: 'approved' } : p))
      if (selectedEmployee?.id === emp.id) {
        setSelectedEmployee(prev => ({ ...prev, status: 'approved' }))
      }
      flash(`Approved "${emp.full_name}". They can now scan and record attendance.`)
    } catch (error) {
      console.error('Error approving employee:', error)
      flash('Failed to approve employee. Please try again.', 'error')
    }
  }

  const rejectOrDeleteEmployee = (emp, e) => {
    if (e) e.stopPropagation()
    if (emp.id === adminProfile?.id) {
      flash('You cannot delete your own currently signed-in administrator account.', 'error')
      return
    }
    const isPending = emp.status !== 'approved'
    const isTargetAdmin = emp.role === 'admin'
    setConfirmReq({
      title: isPending
        ? 'Reject Pending Registration'
        : isTargetAdmin
          ? 'Permanently Delete Administrator Account'
          : 'Permanently Delete Employee Account',
      message: isPending
        ? `Reject and permanently delete the pending registration for "${emp.full_name}" from Supabase (including login credentials)?`
        : isTargetAdmin
          ? `Permanently delete the administrator account for "${emp.full_name}" from Supabase (including login credentials)? This action cannot be undone.`
          : `Permanently delete the employee account for "${emp.full_name}" from Supabase (including login credentials and all attendance records)? This action cannot be undone.`,
      confirmLabel: isPending ? 'Reject & Delete' : 'Delete Permanently',
      tone: 'danger',
      onConfirm: async () => {
        try {
          const { data, error } = await supabase.rpc('admin_delete_user', {
            p_user_id: emp.id
          })

          if (error) {
            if (error.code === 'PGRST202' || String(error.message).includes('admin_delete_user')) {
              throw new Error('Permanent delete SQL is not installed yet. Please run supabase/delete_user_permanently.sql in Supabase SQL Editor.')
            }
            throw error
          }

          if (!data?.success) {
            throw new Error(data?.error || 'Could not permanently delete account.')
          }

          setEmployees(prev => prev.filter(p => p.id !== emp.id))
          setSelectedIds(prev => prev.filter(id => id !== emp.id))
          if (selectedEmployee?.id === emp.id) {
            setSelectedEmployee(null)
          }
          flash(`Permanently deleted "${emp.full_name}" from Supabase${isPending ? ' (pending registration rejected)' : ' including login credentials and attendance records'}.`)
        } catch (error) {
          console.error('Error deleting account:', error)
          flash('Failed to delete account: ' + (error.message || 'Unknown error'), 'error')
        }
      }
    })
  }

  const toggleSelect = (id, e) => {
    if (e) e.stopPropagation()
    setSelectedIds(prev =>
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    )
  }

  const toggleSelectAll = () => {
    const visibleIds = filteredEmployees.map(e => e.id)
    const allSelected = visibleIds.every(id => selectedIds.includes(id))
    if (allSelected) {
      setSelectedIds(prev => prev.filter(id => !visibleIds.includes(id)))
    } else {
      setSelectedIds(prev => Array.from(new Set([...prev, ...visibleIds])))
    }
  }

  const handleBulkApprove = () => {
    if (selectedIds.length === 0) return
    const count = selectedIds.length
    const pendingCount = employees.filter(e => selectedIds.includes(e.id) && e.status !== 'approved').length
    setConfirmReq({
      title: 'Approve Selected Accounts',
      message: `Approve ${count} selected employee account${count > 1 ? 's' : ''}${pendingCount > 0 ? ` (${pendingCount} still pending approval)` : ''}?`,
      confirmLabel: `Approve ${count} Account${count > 1 ? 's' : ''}`,
      tone: 'success',
      onConfirm: async () => {
        try {
          const { error } = await supabase
            .from('profiles')
            .update({ status: 'approved' })
            .in('id', selectedIds)

          if (error) throw error

          setEmployees(prev => prev.map(p => selectedIds.includes(p.id) ? { ...p, status: 'approved' } : p))
          setSelectedIds([])
          flash(`Successfully approved ${count} account${count > 1 ? 's' : ''}.`)
        } catch (error) {
          console.error('Bulk approve error:', error)
          flash('Failed to bulk approve: ' + (error.message || 'Unknown error'), 'error')
        }
      }
    })
  }

  const handleBulkReject = () => {
    if (selectedIds.length === 0) return
    const targetIds = selectedIds.filter(id => id !== adminProfile?.id)
    if (targetIds.length === 0) {
      flash('You cannot delete your own currently signed-in administrator account.', 'error')
      return
    }
    const skippedSelf = targetIds.length !== selectedIds.length
    const count = targetIds.length
    setConfirmReq({
      title: 'Permanently Delete Selected Accounts',
      message: `Permanently delete ${count} selected account${count > 1 ? 's' : ''} from Supabase (including login credentials and attendance records)?${skippedSelf ? ' Your own signed-in admin account will be skipped.' : ''} This action cannot be undone.`,
      confirmLabel: `Delete ${count} Permanently`,
      tone: 'danger',
      onConfirm: async () => {
        try {
          const { data, error } = await supabase.rpc('admin_delete_users', {
            p_user_ids: targetIds
          })

          if (error) {
            if (error.code === 'PGRST202' || String(error.message).includes('admin_delete_users')) {
              throw new Error('Permanent delete SQL is not installed yet. Please run supabase/delete_user_permanently.sql in Supabase SQL Editor.')
            }
            throw error
          }

          if (!data?.success) {
            throw new Error(data?.error || 'Could not permanently delete selected accounts.')
          }

          setEmployees(prev => prev.filter(p => !targetIds.includes(p.id)))
          setSelectedIds([])
          if (selectedEmployee && targetIds.includes(selectedEmployee.id)) {
            setSelectedEmployee(null)
          }
          flash(`Permanently deleted ${data.deleted ?? count} account${(data.deleted ?? count) > 1 ? 's' : ''} from Supabase.${skippedSelf ? ' (Your own account was skipped.)' : ''}`)
        } catch (error) {
          console.error('Bulk delete error:', error)
          flash('Failed to bulk delete: ' + (error.message || 'Unknown error'), 'error')
        }
      }
    })
  }

  const handleBulkEmploymentUpdate = async () => {
    if (selectedIds.length === 0) return
    if (!bulkEmploymentStatus) {
      flash('Select an employment status first before applying a bulk update.', 'error')
      return
    }
    const count = selectedIds.length
    const nextStatus = bulkEmploymentStatus === '__CLEAR__' ? '' : bulkEmploymentStatus
    const label = nextStatus || 'Not Set'
    const clearsContract = !isContractEmploymentStatus(nextStatus)

    setConfirmReq({
      title: 'Bulk Update Employment Status',
      message: `Update employment status to "${label}" for ${count} selected employee${count > 1 ? 's' : ''}?${clearsContract ? ' Any contract end date on non-contract statuses will be cleared.' : ''}`,
      confirmLabel: `Update ${count} Employee${count > 1 ? 's' : ''}`,
      tone: 'success',
      onConfirm: async () => {
        setSavingBulkStatus(true)
        try {
          const payload = clearsContract
            ? { employment_status: nextStatus, contract_end_date: null }
            : { employment_status: nextStatus }

          const { error } = await supabase
            .from('profiles')
            .update(payload)
            .in('id', selectedIds)

          if (error) throw error

          setEmployees(prev => prev.map(p => selectedIds.includes(p.id) ? { ...p, ...payload } : p))
          if (selectedEmployee && selectedIds.includes(selectedEmployee.id)) {
            setSelectedEmployee(prev => ({ ...prev, ...payload }))
          }
          setBulkEmploymentStatus('')
          setSelectedIds([])
          flash(`Updated employment status to "${label}" for ${count} employee${count > 1 ? 's' : ''}.`)
        } catch (error) {
          console.error('Bulk employment status update error:', error)
          flash('Failed to update employment status: ' + (error.message || 'Please run supabase/add_employment_status.sql in Supabase SQL Editor.'), 'error')
        } finally {
          setSavingBulkStatus(false)
        }
      }
    })
  }

  const openEditModal = (emp, e) => {
    if (e) e.stopPropagation()
    setEditingEmp(emp)
    setEditDept(emp.department || '')
    setEditPos(emp.position || '')
    setEditEmploymentStatus(emp.employment_status || '')
    setEditContractEndDate(emp.contract_end_date ? String(emp.contract_end_date).slice(0, 10) : '')
    const sched = normalizeSchedule(emp.work_schedule)
    if (!sched.regular_days_label) {
      sched.regular_days_label = buildOfficialHoursLabel(sched)
    }
    setEditSchedule(sched)
  }

  const applySchedulePreset = (presetKey) => {
    const preset = SCHEDULE_PRESETS[presetKey]
    if (!preset) return
    setEditSchedule({
      ...preset.schedule,
      morning: { ...preset.schedule.morning },
      afternoon: { ...preset.schedule.afternoon },
      night: { ...preset.schedule.night },
      saturdays_label: editSchedule.saturdays_label || ''
    })
  }

  const updateShiftField = (shiftKey, field, value) => {
    setEditSchedule(prev => {
      const next = {
        ...prev,
        preset: 'custom',
        [shiftKey]: {
          ...prev[shiftKey],
          [field]: value
        }
      }
      if (!next.morning.enabled && !next.afternoon.enabled && !next.night.enabled) {
        return prev // Keep at least one shift enabled
      }
      next.regular_days_label = buildOfficialHoursLabel({ ...next, regular_days_label: '' })
      return next
    })
  }

  const handleSaveEmpEdit = async (e) => {
    e.preventDefault()
    if (!editingEmp) return
    setSavingEdit(true)
    try {
      const updatedSchedule = {
        ...editSchedule,
        regular_days_label: editSchedule.regular_days_label?.trim() || buildOfficialHoursLabel(editSchedule),
        saturdays_label: editSchedule.saturdays_label?.trim() || ''
      }
      const normalizedContractEnd =
        isContractEmploymentStatus(editEmploymentStatus) && editContractEndDate
          ? editContractEndDate
          : null

      const { error } = await supabase
        .from('profiles')
        .update({
          department: editDept.trim(),
          position: editPos.trim(),
          employment_status: editEmploymentStatus || '',
          contract_end_date: normalizedContractEnd,
          work_schedule: updatedSchedule
        })
        .eq('id', editingEmp.id)

      if (error) throw error

      const patch = {
        department: editDept.trim(),
        position: editPos.trim(),
        employment_status: editEmploymentStatus || '',
        contract_end_date: normalizedContractEnd,
        work_schedule: updatedSchedule
      }
      setEmployees(prev => prev.map(p => p.id === editingEmp.id ? { ...p, ...patch } : p))
      if (selectedEmployee?.id === editingEmp.id) {
        setSelectedEmployee(prev => ({ ...prev, ...patch }))
      }
      setEditingEmp(null)
      flash(`Updated details and work schedule for "${editingEmp.full_name}".`)
    } catch (error) {
      console.error('Error saving staff details/schedule:', error)
      flash('Failed to update: ' + (error.message || 'Please make sure you ran update_schedule_and_offline.sql in Supabase SQL Editor.'), 'error')
    } finally {
      setSavingEdit(false)
    }
  }

  const exportEmployeesToCSV = () => {
    const generatedAt = new Date().toLocaleString('en-US', {
      month: 'short', day: 'numeric', year: 'numeric',
      hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Manila'
    })
    const approvedCount = employees.filter(e => e.status === 'approved').length
    const pendingCount = employees.filter(e => e.status !== 'approved').length

    const columns = [
      { header: '#', width: 36, align: 'Center', type: 'Number' },
      { header: 'FULL NAME', width: 165, align: 'Left' },
      { header: 'SEX / GENDER', width: 78, align: 'Center' },
      { header: 'EMAIL ADDRESS', width: 175, align: 'Left' },
      { header: 'DEPARTMENT / OFFICE', width: 145, align: 'Left' },
      { header: 'POSITION / DESIGNATION', width: 140, align: 'Left' },
      { header: 'EMPLOYMENT STATUS', width: 120, align: 'Center' },
      { header: 'CONTRACT END DATE', width: 115, align: 'Center' },
      { header: 'WORK SCHEDULE', width: 165, align: 'Left' },
      { header: 'ROLE', width: 68, align: 'Center' },
      { header: 'STATUS', width: 85, align: 'Center' },
      { header: 'PHONE', width: 95, align: 'Center' },
      { header: 'JOINED DATE', width: 95, align: 'Center' }
    ]

    const rows = employees.map((e, idx) => {
      const statusUpper = (e.status || 'pending').toUpperCase()
      return [
        idx + 1,
        e.full_name || '',
        e.gender || 'N/A',
        e.email || '',
        e.department || 'Unassigned',
        e.position || 'Unassigned',
        e.employment_status || 'Unset',
        e.contract_end_date ? String(e.contract_end_date).slice(0, 10) : '',
        `${getScheduleBadgeText(e.work_schedule)} (${buildOfficialHoursLabel(e.work_schedule)})`,
        (e.role || 'user').toUpperCase(),
        { value: statusUpper, style: statusUpper === 'APPROVED' ? 'good' : 'warn' },
        e.phone || 'N/A',
        e.created_at
          ? new Date(e.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'Asia/Manila' })
          : ''
      ]
    })

    const summaryRow = [
      '',
      'TOTAL DIRECTORY',
      `${employees.length} Staff`,
      '',
      `Approved: ${approvedCount}`,
      `Pending: ${pendingCount}`,
      '', '', '', '', ''
    ]

    downloadStyledExcel({
      fileName: `Malimono_Staff_Directory_${new Date().toISOString().split('T')[0]}.xls`,
      sheetName: 'Staff Directory',
      subtitle: 'OFFICIAL MUNICIPAL STAFF DIRECTORY',
      metaItems: [
        { label: 'Generated (PHT):', value: generatedAt },
        { label: 'Total Staff:', value: String(employees.length) },
        { label: 'Approved:', value: String(approvedCount) }
      ],
      columns,
      rows,
      summaryRow
    })
  }

  const exportEmployeeAttendanceCSV = () => {
    if (!selectedEmployee) return
    const headers = [
      'Employee Name',
      'Department',
      'Position',
      'Date',
      'Time In',
      'Time In Location',
      'Time Out',
      'Time Out Location',
      'Hours Worked',
      'Status'
    ]
    const rows = filteredRecords.map(r => {
      const inTime = r.time_in ? new Date(r.time_in) : null
      const outTime = r.time_out ? new Date(r.time_out) : null
      const hours = inTime && outTime ? ((outTime - inTime) / (1000 * 60 * 60)).toFixed(2) : '0.00'
      const inLoc = r.time_in_location || (r.time_in_latitude ? `${r.time_in_latitude}, ${r.time_in_longitude}` : '')
      const outLoc = r.time_out_location || (r.time_out_latitude ? `${r.time_out_latitude}, ${r.time_out_longitude}` : '')
      const todayKey = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' })
      const recDateKey = inTime ? inTime.toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' }) : ''
      const csvStatus = outTime ? 'Completed' : (recDateKey === todayKey ? 'In Progress' : 'Time In Only')
      return [
        `"${selectedEmployee.full_name.replace(/"/g, '""')}"`,
        `"${(selectedEmployee.department || 'N/A').replace(/"/g, '""')}"`,
        `"${(selectedEmployee.position || 'N/A').replace(/"/g, '""')}"`,
        `"${recDateKey}"`,
        `"${inTime ? inTime.toLocaleTimeString('en-US', { timeZone: 'Asia/Manila' }) : ''}"`,
        `"${inLoc.replace(/"/g, '""')}"`,
        `"${outTime ? outTime.toLocaleTimeString('en-US', { timeZone: 'Asia/Manila' }) : ''}"`,
        `"${outLoc.replace(/"/g, '""')}"`,
        hours,
        `"${csvStatus}"`
      ]
    })
    const csvContent = [headers.join(','), ...rows.map(r => r.join(','))].join('\r\n')
    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `attendance_${selectedEmployee.full_name.replace(/\s+/g, '_')}_${new Date().toISOString().split('T')[0]}.csv`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }

  // Render Time with location badge & Google Maps link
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
              className="inline-flex items-center gap-1 mt-1 text-[10px] text-emerald-800 hover:text-emerald-950 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-1.5 py-0.5 rounded transition-colors max-w-[130px] truncate shadow-2xs font-normal"
              title={`${displayLoc} (Click to open map)`}
              onClick={(e) => e.stopPropagation()}
            >
              <MapPin className="w-2.5 h-2.5 flex-shrink-0 text-emerald-600" />
              <span className="truncate">{displayLoc}</span>
            </a>
          ) : (
            <span
              className="inline-flex items-center gap-1 mt-1 text-[10px] text-gray-600 bg-gray-100 px-1.5 py-0.5 rounded max-w-[130px] truncate font-normal"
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

  const fetchEmployeeRecords = async (userId) => {
    try {
      setLoadingRecords(true)
      const { data, error } = await supabase
        .from('attendance_records')
        .select('*')
        .eq('user_id', userId)
        .order('time_in', { ascending: false })

      if (error) throw error
      setEmployeeRecords(data || [])
      setCurrentPage(1)
    } catch (error) {
      console.error('Error fetching employee records:', error)
    } finally {
      setLoadingRecords(false)
    }
  }

  const filteredEmployees = employees.filter(emp => {
    if (employmentFilter === 'unset') {
      if (emp.employment_status) return false
    } else if (employmentFilter !== 'all') {
      if (emp.employment_status !== employmentFilter) return false
    }
    if (!searchTerm) return true
    const term = searchTerm.toLowerCase()
    return (
      emp.full_name?.toLowerCase().includes(term) ||
      emp.email?.toLowerCase().includes(term) ||
      emp.department?.toLowerCase().includes(term) ||
      emp.position?.toLowerCase().includes(term) ||
      emp.employment_status?.toLowerCase().includes(term)
    )
  })

  const filteredRecords = employeeRecords.filter(record => {
    if (!startDate && !endDate) return true
    const recordDate = new Date(record.time_in)
    const start = startDate ? new Date(startDate) : null
    const end = endDate ? new Date(endDate) : null
    if (end) end.setHours(23, 59, 59)
    if (start && recordDate < start) return false
    if (end && recordDate > end) return false
    return true
  })

  const handleDownloadDTR = async () => {
    if (!selectedEmployee) return
    if (!startDate || !endDate) {
      flash('Please select start and end dates for the DTR period.', 'error')
      return
    }
    if (filteredRecords.length === 0) {
      flash('No attendance records found for the selected date range.', 'error')
      return
    }

    // Auto-fill the In Charge block from the employee's department
    const deptName = String(selectedEmployee.department || '').trim()
    let inChargeOptions = {}
    if (deptName) {
      let dept = deptInChargeCache[deptName] || null
      if (!dept) {
        dept = await fetchDepartmentByName(deptName)
        if (dept && dept.in_charge_name && dept.in_charge_position) {
          setDeptInChargeCache(prev => ({ ...prev, [deptName]: dept }))
        }
      }
      if (dept && dept.in_charge_name && dept.in_charge_position) {
        inChargeOptions = {
          inChargeName: dept.in_charge_name,
          inChargePosition: dept.in_charge_position
        }
      } else {
        flash(`DTR printed with a blank In Charge — set the In-Charge official for "${deptName}" on the Departments page.`)
      }
    } else {
      flash('DTR printed with a blank In Charge — this employee has no department assigned.')
    }

    setGeneratingPDF(true)
    try {
      // Regular days / Saturdays intentionally stay blank (handwritten on the form)
      generateDTRPDF(selectedEmployee, filteredRecords, startDate, endDate, inChargeOptions)
      flash(`DTR (Form 48) PDF generated for ${selectedEmployee.full_name}${inChargeOptions.inChargeName ? ` — In Charge: ${inChargeOptions.inChargeName} (${inChargeOptions.inChargePosition})` : ''}.`)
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

  const formatTime = (dateString) => {
    if (!dateString) return '--:--'
    return new Date(dateString).toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZone: 'Asia/Manila'
    })
  }

  const formatDate = (dateString) => {
    return new Date(dateString).toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'Asia/Manila'
    })
  }

  const getStatusBadge = (record) => {
    if (record.time_out) {
      const hour = new Date(record.time_in).getHours()
      const isLate = hour >= 9
      return (
        <span className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-sm font-medium ${isLate ? 'text-yellow-700 bg-yellow-50' : 'text-green-700 bg-green-50'
          }`}>
          {isLate ? <TrendingUp className="w-3 h-3" /> : <CheckCircle className="w-3 h-3" />}
          {isLate ? 'Late' : 'Completed'}
        </span>
      )
    }
    const todayKey = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' })
    const recDateKey = record.time_in
      ? new Date(record.time_in).toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' })
      : ''
    if (recDateKey && recDateKey < todayKey) {
      return (
        <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-sm font-medium text-amber-700 bg-amber-50">
          <AlertCircle className="w-3 h-3" />
          Time In Only
        </span>
      )
    }
    return (
      <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-sm font-medium text-blue-700 bg-blue-50">
        <ClockIcon className="w-3 h-3" />
        In Progress
      </span>
    )
  }

  // Group employee records into shift sessions per day using the employee's assigned schedule
  const groupedEmployeeDays = useMemo(() => {
    const groups = {}
    const sched = normalizeSchedule(selectedEmployee?.work_schedule)

    filteredRecords.forEach((record) => {
      if (!record.time_in) return
      const dateObj = new Date(record.time_in)
      const dateKey = dateObj.toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' })

      if (!groups[dateKey]) {
        groups[dateKey] = {
          dateKey,
          dateObj,
          morningRecord: null,
          afternoonRecord: null,
          nightRecord: null,
          records: []
        }
      }

      groups[dateKey].records.push(record)

      const session = classifyRecordSession(record, sched)
      if (session === 'MORNING') {
        if (!groups[dateKey].morningRecord || new Date(record.time_in) < new Date(groups[dateKey].morningRecord.time_in)) {
          groups[dateKey].morningRecord = record
        }
      } else if (session === 'NIGHT') {
        if (!groups[dateKey].nightRecord || new Date(record.time_in) < new Date(groups[dateKey].nightRecord.time_in)) {
          groups[dateKey].nightRecord = record
        }
      } else {
        if (!groups[dateKey].afternoonRecord || new Date(record.time_in) < new Date(groups[dateKey].afternoonRecord.time_in)) {
          groups[dateKey].afternoonRecord = record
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
      const { status, statusLabel } = computeDayAttendanceStatus(day, sched)

      return {
        ...day,
        morningHours,
        afternoonHours,
        nightHours,
        totalHours: totalHours > 0 ? totalHours : 0,
        status,
        statusLabel,
        formattedDate: day.dateObj.toLocaleDateString('en-US', {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
          year: 'numeric',
          timeZone: 'Asia/Manila'
        })
      }
    })
  }, [filteredRecords, selectedEmployee])

  const recordStats = {
    totalRecords: groupedEmployeeDays.length,
    totalHours: groupedEmployeeDays.reduce((sum, d) => sum + d.totalHours, 0).toFixed(1),
    completed: groupedEmployeeDays.filter(d => d.status === 'completed').length
  }

  const paginatedDays = groupedEmployeeDays.slice(
    (currentPage - 1) * itemsPerPage,
    currentPage * itemsPerPage
  )
  const totalPages = Math.ceil(groupedEmployeeDays.length / itemsPerPage)

  // Employee detail view
  if (selectedEmployee) {
    return (
      <div className="space-y-8 animate-fade-in">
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

        {/* Employee Header */}
        <div className="ui-card border-l-4 border-l-primary-700 p-5 sm:p-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              <button
                onClick={() => setSelectedEmployee(null)}
                className="p-2 rounded-control border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 transition-colors shrink-0"
                title="Back to Staff Directory"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div className="w-14 h-14 bg-primary-50 border border-primary-200 rounded-panel flex items-center justify-center shrink-0 overflow-hidden">
                {selectedEmployee.profile_picture ? (
                  <img
                    src={selectedEmployee.profile_picture}
                    alt="Profile"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <User className="w-7 h-7 text-primary-700" />
                )}
              </div>
              <div className="min-w-0">
                <h1 className="ui-page-title truncate">{selectedEmployee.full_name}</h1>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-slate-600 text-xs sm:text-sm">
                  {selectedEmployee.position && <span className="font-medium">{selectedEmployee.position}</span>}
                  {selectedEmployee.department && (
                    <span className="inline-flex items-center gap-1">
                      <Building2 className="w-3.5 h-3.5 text-slate-400" /> {selectedEmployee.department}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-control bg-slate-100 border border-slate-200 text-slate-700 font-semibold text-[11px]">
                    <Clock className="w-3 h-3 text-primary-600" /> {getScheduleBadgeText(selectedEmployee.work_schedule)} ({buildOfficialHoursLabel(selectedEmployee.work_schedule)})
                  </span>
                  <button
                    onClick={(e) => openEditModal(selectedEmployee, e)}
                    className="ui-btn ui-btn-subtle ui-btn-sm py-0.5 px-2 text-[11px]"
                  >
                    <Edit3 size={12} /> Edit Role & Schedule
                  </button>
                  {selectedEmployee.phone && (
                    <span className="inline-flex items-center gap-1 text-xs">
                      <Phone className="w-3.5 h-3.5 text-slate-400" /> {selectedEmployee.phone}
                    </span>
                  )}
                </div>
                <p className="text-slate-500 text-xs mt-1 flex items-center gap-1">
                  <Mail className="w-3.5 h-3.5 text-slate-400" /> {selectedEmployee.email}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
              <span className="ui-badge bg-slate-100 border-slate-200 text-slate-700 capitalize">
                {selectedEmployee.role}
              </span>
              <span className={`ui-badge ${selectedEmployee.status === 'approved'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-amber-50 border-amber-200 text-amber-800'
                }`}>
                {selectedEmployee.status === 'approved' ? 'Approved' : 'Pending Approval'}
              </span>
              {selectedEmployee.status !== 'approved' && (
                <button
                  onClick={(e) => approveEmployee(selectedEmployee, e)}
                  className="ui-btn ui-btn-primary ui-btn-sm"
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  Approve
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Stats Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
          <div className="ui-card px-4 py-3 flex items-center justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Total Records</p>
              <p className="text-xl sm:text-2xl font-bold text-slate-900 tabular-nums mt-0.5">{recordStats.totalRecords}</p>
            </div>
            <div className="w-9 h-9 rounded-control bg-primary-50 border border-primary-100 text-primary-700 flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4" />
            </div>
          </div>
          <div className="ui-card px-4 py-3 flex items-center justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Total Hours</p>
              <p className="text-xl sm:text-2xl font-bold text-slate-900 tabular-nums mt-0.5">{recordStats.totalHours}h</p>
            </div>
            <div className="w-9 h-9 rounded-control bg-slate-100 border border-slate-200 text-slate-700 flex items-center justify-center shrink-0">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div className="ui-card px-4 py-3 flex items-center justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Completed Days</p>
              <p className="text-xl sm:text-2xl font-bold text-slate-900 tabular-nums mt-0.5">{recordStats.completed}</p>
            </div>
            <div className="w-9 h-9 rounded-control bg-emerald-50 border border-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
              <CheckCircle className="w-4 h-4" />
            </div>
          </div>
        </div>

        {/* Date Filters + DTR */}
        <div className="ui-card p-5 sm:p-6">
          <h2 className="text-xl font-bold text-gray-900 mb-4">Attendance Records</h2>
          <div className="flex flex-wrap gap-4 items-end">
            <div className="flex-1 min-w-[200px]">
              <label className="block text-sm font-medium text-gray-700 mb-2">Start Date</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
              />
            </div>
            <div className="flex-1 min-w-[200px]">
              <label className="block text-sm font-medium text-gray-700 mb-2">End Date</label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
              />
            </div>
            <button
              onClick={handleDownloadDTR}
              disabled={generatingPDF}
              className="flex items-center gap-2 bg-primary-600 text-white px-5 py-2 rounded-lg font-medium hover:bg-primary-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed shadow-sm"
            >
              <Download className="w-5 h-5" />
              {generatingPDF ? 'Generating...' : 'Download DTR'}
            </button>
            <button
              onClick={exportEmployeeAttendanceCSV}
              disabled={filteredRecords.length === 0}
              className="flex items-center gap-2 bg-emerald-600 text-white px-5 py-2 rounded-lg font-medium hover:bg-emerald-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed shadow-sm"
              title="Export filtered records to CSV"
            >
              <FileSpreadsheet className="w-5 h-5" />
              Export CSV
            </button>
          </div>
          <div className="flex gap-2 mt-4">
            <button onClick={() => setPresetRange(7)} className="px-3 py-1 text-sm bg-gray-100 hover:bg-gray-200 rounded-lg transition-colors">This Week</button>
            <button onClick={() => setPresetRange(30)} className="px-3 py-1 text-sm bg-gray-100 hover:bg-gray-200 rounded-lg transition-colors">This Month</button>
            <button onClick={() => { setStartDate(''); setEndDate('') }} className="px-3 py-1 text-sm bg-gray-100 hover:bg-gray-200 rounded-lg transition-colors">All Records</button>
          </div>
        </div>

        {/* Records Table */}
        <div className="bg-white rounded-panel shadow-panel border border-slate-200 p-5 sm:p-6">
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-2">
              <ClockIcon className="w-5 h-5 text-primary-600" />
              <h2 className="text-lg font-semibold text-gray-900">
                Showing {filteredRecords.length} records
              </h2>
            </div>
          </div>

          {loadingRecords ? (
            <div className="space-y-4">
              {[...Array(5)].map((_, i) => (
                <div key={i} className="h-16 bg-gray-100 rounded-lg animate-pulse"></div>
              ))}
            </div>
          ) : filteredRecords.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-gray-500">
              <AlertCircle className="w-16 h-16 mb-4 text-gray-300" />
              <p className="text-lg font-medium">No attendance records found</p>
              <p className="text-sm mt-2">This employee has no time in/out records for the selected period</p>
            </div>
          ) : (
            <>
              {(() => {
                const slots = getScheduleSlots(selectedEmployee?.work_schedule)
                const getRec = (day, key) => {
                  if (key === 'MORNING') return day.morningRecord
                  if (key === 'AFTERNOON') return day.afternoonRecord
                  if (key === 'NIGHT') return day.nightRecord
                  return null
                }
                const slotIcon = (key) => {
                  if (key === 'MORNING') return <Sun className="w-3 h-3 text-amber-300" />
                  if (key === 'NIGHT') return <Moon className="w-3 h-3 text-indigo-200" />
                  return <Sunset className="w-3 h-3 text-orange-300" />
                }
                return (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse">
                  <thead>
                    <tr className="bg-primary-700 text-white text-xs">
                      <th className="py-3.5 px-4 font-bold text-left rounded-tl-lg" rowSpan={2}>
                        <div className="flex items-center gap-1.5">
                          <Calendar className="w-4 h-4" /> Date
                        </div>
                      </th>
                      <th className="py-2.5 px-3 font-bold text-center border-l border-white/20" colSpan={2}>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/20 uppercase tracking-wider text-[10px]">
                          {slotIcon(slots.slot1.key)} {slots.slot1.shortLabel}
                        </span>
                      </th>
                      {slots.slot2.key && (
                      <th className="py-2.5 px-3 font-bold text-center border-l border-white/20" colSpan={2}>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/20 uppercase tracking-wider text-[10px]">
                          {slotIcon(slots.slot2.key)} {slots.slot2.shortLabel}
                        </span>
                      </th>
                      )}
                      <th className="py-3.5 px-4 font-bold text-center border-l border-white/20" rowSpan={2}>
                        Hours
                      </th>
                      <th className="py-3.5 px-4 font-bold text-center border-l border-white/20 rounded-tr-lg" rowSpan={2}>
                        Status
                      </th>
                    </tr>
                    <tr className="bg-primary-800 text-white/90 text-[11px] font-semibold border-t border-primary-600/40">
                      <th className="py-1.5 px-3 text-center border-l border-primary-700/50">Time In</th>
                      <th className="py-1.5 px-3 text-center border-l border-primary-700/50">Time Out</th>
                      {slots.slot2.key && (
                        <>
                          <th className="py-1.5 px-3 text-center border-l border-primary-700/50">Time In</th>
                          <th className="py-1.5 px-3 text-center border-l border-primary-700/50">Time Out</th>
                        </>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 text-sm">
                    {paginatedDays.map((day) => {
                      const r1 = getRec(day, slots.slot1.key)
                      const r2 = slots.slot2.key ? getRec(day, slots.slot2.key) : null
                      return (
                      <tr
                        key={day.dateKey}
                        className="hover:bg-gray-50 transition-colors"
                      >
                        <td className="py-3.5 px-4 text-gray-900 font-semibold whitespace-nowrap">{day.formattedDate}</td>
                        <td className="py-3.5 px-3 text-center text-gray-700 font-medium border-l border-gray-100 bg-amber-50/20">
                          {renderTimeWithLocation(r1?.time_in, r1, true)}
                        </td>
                        <td className="py-3.5 px-3 text-center text-gray-700 font-medium border-l border-gray-100 bg-amber-50/20">
                          {renderTimeWithLocation(r1?.time_out, r1, false)}
                        </td>
                        {slots.slot2.key && (
                          <>
                            <td className="py-3.5 px-3 text-center text-gray-700 font-medium border-l border-gray-100 bg-blue-50/20">
                              {renderTimeWithLocation(r2?.time_in, r2, true)}
                            </td>
                            <td className="py-3.5 px-3 text-center text-gray-700 font-medium border-l border-gray-100 bg-blue-50/20">
                              {renderTimeWithLocation(r2?.time_out, r2, false)}
                            </td>
                          </>
                        )}
                        <td className="py-3.5 px-4 text-center font-bold text-gray-900 border-l border-gray-100">
                          {day.totalHours > 0 ? `${day.totalHours.toFixed(1)}h` : '--'}
                        </td>
                        <td className="py-3.5 px-4 text-center border-l border-gray-100">
                          {day.status === 'in-progress' ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded text-xs font-semibold text-blue-800 bg-blue-50 border border-blue-200">
                              <ClockIcon className="w-3 h-3" /> In Progress
                            </span>
                          ) : day.status === 'incomplete' ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200">
                              <AlertCircle className="w-3 h-3" /> {day.statusLabel}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200">
                              <CheckCircle className="w-3 h-3" /> {day.statusLabel}
                            </span>
                          )}
                        </td>
                      </tr>
                    )})}
                  </tbody>
                </table>
              </div>
                )
              })()}

              {totalPages > 1 && (
                <div className="flex items-center justify-between mt-6 pt-6 border-t border-gray-200">
                  <p className="text-sm text-gray-600">
                    Showing {(currentPage - 1) * itemsPerPage + 1} to {Math.min(currentPage * itemsPerPage, filteredRecords.length)} of {filteredRecords.length} records
                  </p>
                  <div className="flex gap-2">
                    <button
                      onClick={() => setCurrentPage(Math.max(1, currentPage - 1))}
                      disabled={currentPage === 1}
                      className="px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                    >
                      Previous
                    </button>
                    {[...Array(totalPages)].map((_, i) => (
                      <button
                        key={i}
                        onClick={() => setCurrentPage(i + 1)}
                        className={`px-4 py-2 rounded-lg transition-colors ${currentPage === i + 1
                            ? 'bg-primary-600 text-white'
                            : 'border border-gray-300 hover:bg-gray-50'
                          }`}
                      >
                        {i + 1}
                      </button>
                    ))}
                    <button
                      onClick={() => setCurrentPage(Math.min(totalPages, currentPage + 1))}
                      disabled={currentPage === totalPages}
                      className="px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        <ConfirmDialog request={confirmReq} onClose={() => setConfirmReq(null)} />
      </div>
    )
  }

  // Employee list view
  return (
    <div className="space-y-5 animate-fade-in">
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
      <PageHeader
        badge="Administrator Portal"
        badgeIcon={Shield}
        title="Staff Management"
        subtitle="Oversee municipal employees, review roles, and approve registrations"
        actions={
          <button
            onClick={exportEmployeesToCSV}
            className="ui-btn ui-btn-success"
            title="Download styled Staff Directory Excel (.xls) report"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Export Staff Directory (Excel)</span>
            <span className="px-1.5 py-0.5 rounded bg-white/20 text-[11px] font-semibold tabular-nums">
              {employees.length}
            </span>
          </button>
        }
      />

      {/* Direct Administrator Creation */}
      <div className="bg-white rounded-lg shadow-sm border border-purple-200 p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-purple-100 text-purple-700 flex items-center justify-center shrink-0">
              <UserPlus className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-gray-900">Create Administrator Account</h2>
              <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
                Provision another administrator directly — no SQL needed. The account is created approved with full admin access.
              </p>
            </div>
          </div>
          <button
            onClick={() => setAdminFormOpen(prev => !prev)}
            className="self-start sm:self-auto inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold transition-colors shadow-sm"
          >
            <KeyRound className="w-4 h-4" />
            {adminFormOpen ? 'Close Form' : 'New Admin Account'}
          </button>
        </div>

        {adminFormOpen && (
          <form onSubmit={handleCreateAdminAccount} className="mt-5 pt-5 border-t border-gray-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 items-end">
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">Full Name <span className="text-rose-600">*</span></label>
              <input
                type="text"
                value={adminForm.fullName}
                onChange={(e) => setAdminForm(prev => ({ ...prev, fullName: e.target.value }))}
                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-500 focus:border-transparent text-sm"
                placeholder="e.g. Clifford Epis"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">Email Address <span className="text-rose-600">*</span></label>
              <input
                type="email"
                value={adminForm.email}
                onChange={(e) => setAdminForm(prev => ({ ...prev, email: e.target.value }))}
                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-500 focus:border-transparent text-sm"
                placeholder="admin@malimono.gov.ph"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">Temporary Password <span className="text-rose-600">*</span></label>
              <input
                type="text"
                value={adminForm.password}
                onChange={(e) => setAdminForm(prev => ({ ...prev, password: e.target.value }))}
                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-500 focus:border-transparent text-sm"
                placeholder="Min. 6 characters — share privately"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">Department / Office</label>
              {departmentsList.length > 0 ? (
                <select
                  value={adminForm.department}
                  onChange={(e) => setAdminForm(prev => ({ ...prev, department: e.target.value }))}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-500 focus:border-transparent text-sm"
                >
                  <option value="">-- Select department --</option>
                  {departmentsList.map(d => (
                    <option key={d.id} value={d.name}>{d.name}</option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={adminForm.department}
                  onChange={(e) => setAdminForm(prev => ({ ...prev, department: e.target.value }))}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-500 focus:border-transparent text-sm"
                  placeholder="Optional (add choices under Departments)"
                />
              )}
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">Position / Designation</label>
              <input
                type="text"
                value={adminForm.position}
                onChange={(e) => setAdminForm(prev => ({ ...prev, position: e.target.value }))}
                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-500 focus:border-transparent text-sm"
                placeholder="e.g. HR Manager (optional)"
              />
            </div>
            <button
              type="submit"
              disabled={creatingAdmin}
              className="inline-flex items-center justify-center gap-2 bg-purple-600 hover:bg-purple-700 text-white px-5 py-2.5 rounded-md font-bold text-xs sm:text-sm transition-colors disabled:opacity-50 shadow-sm"
            >
              <UserPlus className="w-4 h-4" />
              {creatingAdmin ? 'CREATING...' : 'CREATE ADMIN ACCOUNT'}
            </button>
            <p className="sm:col-span-2 lg:col-span-3 text-[11px] text-gray-500">
              The temporary password should be shared privately and changed by the new administrator from their Profile page. Admin accounts do not log attendance.
            </p>
          </form>
        )}
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="ui-card px-4 py-3 flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Total Staff</p>
            <p className="text-xl sm:text-2xl font-bold text-slate-900 tabular-nums mt-0.5">{employees.length}</p>
          </div>
          <div className="w-9 h-9 rounded-control bg-primary-50 border border-primary-100 text-primary-700 flex items-center justify-center shrink-0">
            <Users className="w-4 h-4" />
          </div>
        </div>
        <div className="ui-card px-4 py-3 flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Regular Employees</p>
            <p className="text-xl sm:text-2xl font-bold text-slate-900 tabular-nums mt-0.5">{employees.filter(e => e.role === 'user').length}</p>
          </div>
          <div className="w-9 h-9 rounded-control bg-emerald-50 border border-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
            <CheckCircle className="w-4 h-4" />
          </div>
        </div>
        <div className="ui-card px-4 py-3 flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Pending Approvals</p>
            <p className="text-xl sm:text-2xl font-bold text-slate-900 tabular-nums mt-0.5">{employees.filter(e => e.status !== 'approved').length}</p>
          </div>
          <div className="w-9 h-9 rounded-control bg-amber-50 border border-amber-100 text-amber-700 flex items-center justify-center shrink-0">
            <Hourglass className="w-4 h-4" />
          </div>
        </div>
        <div className="ui-card px-4 py-3 flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Administrators</p>
            <p className="text-xl sm:text-2xl font-bold text-slate-900 tabular-nums mt-0.5">{employees.filter(e => e.role === 'admin').length}</p>
          </div>
          <div className="w-9 h-9 rounded-control bg-slate-100 border border-slate-200 text-slate-700 flex items-center justify-center shrink-0">
            <User className="w-4 h-4" />
          </div>
        </div>
      </div>

      {/* Search, Employment Status Filter & Summary Count Breakdown */}
      <div className="bg-white rounded-panel shadow-panel border border-slate-200 p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 transform -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              type="text"
              placeholder="Search employees by name, email, department, position, or employment status..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-4 py-2 border border-slate-300 rounded-control focus:ring-2 focus:ring-primary-500/30 focus:border-primary-600 text-sm"
            />
          </div>
          <div className="sm:w-56">
            <select
              value={employmentFilter}
              onChange={(e) => setEmploymentFilter(e.target.value)}
              aria-label="Filter by employment status"
              className="w-full px-3 py-2 border border-slate-300 rounded-control bg-white focus:ring-2 focus:ring-primary-500/30 focus:border-primary-600 text-sm text-slate-800"
            >
              <option value="all">All Employment Statuses</option>
              {EMPLOYMENT_STATUS_OPTIONS.map((st) => (
                <option key={st} value={st}>{st}</option>
              ))}
              <option value="unset">Not Set</option>
            </select>
          </div>
        </div>

        {/* Clickable Employment Status Summary Count Breakdown */}
        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mr-1">
            By Status:
          </span>
          {[
            { key: 'all', label: 'All', count: employees.length },
            ...EMPLOYMENT_STATUS_OPTIONS.map((st) => ({
              key: st,
              label: st,
              count: employees.filter(e => e.employment_status === st).length,
            })),
            {
              key: 'unset',
              label: 'Not Set',
              count: employees.filter(e => !e.employment_status).length,
            },
          ].map((chip) => {
            const active = employmentFilter === chip.key
            return (
              <button
                key={chip.key}
                type="button"
                onClick={() => setEmploymentFilter(chip.key)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-control border text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-primary-700 text-white border-primary-700'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <span>{chip.label}</span>
                <span className={`px-1.5 py-0 rounded text-[11px] font-bold tabular-nums ${
                  active ? 'bg-white/20 text-white' : 'bg-white text-slate-600 border border-slate-200'
                }`}>
                  {chip.count}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      {/* Bulk Actions Toolbar */}
      {selectedIds.length > 0 && (
        <div className="bg-primary-50 border border-primary-200 rounded-panel p-3.5 sm:p-4 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 animate-slide-up shadow-panel">
          <div className="flex items-center gap-2 text-sm font-bold text-primary-900">
            <CheckSquare className="w-4 h-4 text-primary-600" />
            <span>{selectedIds.length} employee{selectedIds.length !== 1 ? 's' : ''} selected</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {/* Bulk Employment Status Update */}
            <div className="flex items-center gap-1.5 bg-white border border-primary-200 rounded-control px-2 py-1">
              <select
                value={bulkEmploymentStatus}
                onChange={(e) => setBulkEmploymentStatus(e.target.value)}
                aria-label="Bulk update employment status"
                className="text-xs font-medium text-slate-800 bg-transparent focus:outline-none pr-1"
              >
                <option value="">Set employment status...</option>
                {EMPLOYMENT_STATUS_OPTIONS.map((st) => (
                  <option key={st} value={st}>{st}</option>
                ))}
                <option value="__CLEAR__">Clear (Not Set)</option>
              </select>
              <button
                type="button"
                onClick={handleBulkEmploymentUpdate}
                disabled={savingBulkStatus || !bulkEmploymentStatus}
                className="px-2.5 py-1 bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white rounded text-xs font-semibold transition-colors cursor-pointer"
              >
                {savingBulkStatus ? 'Saving...' : 'Apply'}
              </button>
            </div>

            <button
              onClick={handleBulkApprove}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-control text-xs font-semibold transition-colors shadow-panel cursor-pointer"
            >
              <UserCheck size={14} /> Approve Selected
            </button>
            <button
              onClick={handleBulkReject}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-control text-xs font-semibold transition-colors shadow-panel cursor-pointer"
            >
              <Trash2 size={14} /> Reject / Delete Selected
            </button>
            <button
              onClick={() => { setSelectedIds([]); setBulkEmploymentStatus('') }}
              className="px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 rounded-control text-xs font-semibold transition-colors cursor-pointer"
            >
              Clear Selection
            </button>
          </div>
        </div>
      )}

      {/* Employee Table */}
      <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-5 sm:p-6">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-primary-600" />
            <h2 className="text-lg font-semibold text-gray-900">
              Showing {filteredEmployees.length} of {employees.length} employees
            </h2>
          </div>
        </div>

        {loadingEmployees ? (
          <div className="space-y-4">
            {[...Array(5)].map((_, i) => (
              <div key={i} className="h-16 bg-gray-100 rounded-lg animate-pulse"></div>
            ))}
          </div>
        ) : filteredEmployees.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-gray-500">
            <AlertCircle className="w-16 h-16 mb-4 text-gray-300" />
            <p className="text-lg font-medium">No employees found</p>
            <p className="text-sm mt-2">Try adjusting your search terms</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="bg-primary-700 text-white text-xs">
                  <th className="py-3 px-3 text-center w-10 rounded-tl-lg">
                    <input
                      type="checkbox"
                      onChange={toggleSelectAll}
                      checked={filteredEmployees.length > 0 && filteredEmployees.every(e => selectedIds.includes(e.id))}
                      className="rounded border-gray-300 text-primary-600 focus:ring-primary-500 cursor-pointer"
                      title="Select all"
                    />
                  </th>
                  <th className="text-left py-3.5 px-4 font-semibold">Employee</th>
                  <th className="text-left py-3.5 px-4 font-semibold">Department / Position</th>
                  <th className="text-left py-3.5 px-4 font-semibold">Contact</th>
                  <th className="text-left py-3.5 px-4 font-semibold">Employment</th>
                  <th className="text-left py-3.5 px-4 font-semibold">Role</th>
                  <th className="text-left py-3.5 px-4 font-semibold">Status</th>
                  <th className="text-left py-3.5 px-4 font-semibold">Joined</th>
                  <th className="text-center py-3.5 px-4 font-semibold rounded-tr-lg">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 text-sm">
                {filteredEmployees.map((emp) => {
                  const isChecked = selectedIds.includes(emp.id)
                  return (
                    <tr
                      key={emp.id}
                      onClick={() => setSelectedEmployee(emp)}
                      className={`border-b border-gray-100 hover:bg-primary-50/60 cursor-pointer transition-colors ${isChecked ? 'bg-primary-50/40' : ''
                        }`}
                    >
                      <td className="py-3.5 px-3 text-center" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={(e) => toggleSelect(emp.id, e)}
                          className="rounded border-gray-300 text-primary-600 focus:ring-primary-500 cursor-pointer"
                        />
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3">
                          {emp.profile_picture ? (
                            <img
                              src={emp.profile_picture}
                              alt="Profile"
                              className="w-9 h-9 rounded-full object-cover flex-shrink-0"
                            />
                          ) : (
                            <div className="w-9 h-9 bg-primary-100 text-primary-700 font-bold rounded-full flex items-center justify-center text-xs flex-shrink-0">
                              {emp.full_name ? emp.full_name[0].toUpperCase() : 'U'}
                            </div>
                          )}
                          <div>
                            <span className="text-gray-900 font-bold block">{emp.full_name}</span>
                            <span className="text-xs text-gray-400">{emp.email}</span>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-1.5">
                          <div>
                            <p className="text-gray-900 font-medium">
                              {emp.department ? (
                                <span className="bg-primary-50 text-primary-700 px-1.5 py-0.5 rounded text-xs font-semibold border border-primary-200/50">
                                  {emp.department}
                                </span>
                              ) : (
                                <span className="text-gray-400 italic text-xs">No Department</span>
                              )}
                            </p>
                            <p className="text-xs text-gray-500 mt-0.5">{emp.position || 'No Position'}</p>
                            {emp.role !== 'admin' && (
                              <p className="text-[11px] text-indigo-700 font-semibold mt-0.5 flex items-center gap-1">
                                <Clock size={11} /> {getScheduleBadgeText(emp.work_schedule)}
                              </p>
                            )}
                          </div>
                          <button
                            onClick={(e) => openEditModal(emp, e)}
                            className="p-1 text-gray-400 hover:text-primary-600 hover:bg-gray-100 rounded transition-colors"
                            title="Edit Role & Work Schedule"
                          >
                            <Edit3 size={13} />
                          </button>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <p className="text-gray-800 text-xs flex items-center gap-1">
                          <Mail className="w-3 h-3 text-gray-400" /> {emp.email}
                        </p>
                        {emp.phone && (
                          <p className="text-xs text-gray-500 flex items-center gap-1 mt-0.5">
                            <Phone className="w-3 h-3 text-gray-400" /> {emp.phone}
                          </p>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex flex-col items-start gap-1">
                          <span className={`ui-badge ${getEmploymentStatusBadgeClass(emp.employment_status)}`}>
                            {emp.employment_status || 'Not set'}
                          </span>
                          {emp.contract_end_date && (() => {
                            const info = getContractStatusInfo(emp.contract_end_date)
                            if (!info) return null
                            return (
                              <span className={`text-[11px] tabular-nums ${info.className}`}>
                                {info.state === 'expired'
                                  ? `Ended ${info.label}`
                                  : info.state === 'expiring'
                                    ? `Ends ${info.label} (${info.daysLeft}d)`
                                    : `Ends ${info.label}`}
                              </span>
                            )
                          })()}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <span className={`inline-block px-2.5 py-0.5 rounded text-xs font-semibold capitalize ${emp.role === 'admin'
                            ? 'bg-purple-100 text-purple-800 border border-purple-200'
                            : 'bg-blue-50 text-blue-700 border border-blue-200'
                          }`}>
                          {emp.role}
                        </span>
                      </td>
                      <td className="py-3.5 px-4">
                        <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded text-xs font-semibold ${emp.status === 'approved'
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : 'bg-amber-50 text-amber-800 border border-amber-200'
                          }`}>
                          {emp.status === 'approved' ? (
                            <CheckCircle className="w-3 h-3 text-emerald-600" />
                          ) : (
                            <Hourglass className="w-3 h-3 text-amber-600" />
                          )}
                          {emp.status === 'approved' ? 'Approved' : 'Pending'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-gray-500 text-xs">
                        {emp.created_at
                          ? new Date(emp.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                          : 'N/A'}
                      </td>
                      <td className="py-3.5 px-4 text-center" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-center gap-1.5">
                          {emp.status !== 'approved' && (
                            <button
                              onClick={(e) => approveEmployee(emp, e)}
                              className="flex items-center gap-1 px-2.5 py-1 bg-emerald-600 text-white text-xs font-bold rounded hover:bg-emerald-700 transition-colors shadow-sm"
                              title="Approve Account"
                            >
                              <UserCheck className="w-3.5 h-3.5" />
                              Approve
                            </button>
                          )}
                          <button
                            onClick={(e) => openEditModal(emp, e)}
                            className="p-1.5 text-gray-500 hover:text-primary-700 hover:bg-primary-50 rounded transition-colors"
                            title="Edit Role / Department"
                          >
                            <Edit3 size={15} />
                          </button>
                          <button
                            onClick={(e) => rejectOrDeleteEmployee(emp, e)}
                            className="p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded transition-colors"
                            title={emp.status === 'approved' ? "Delete Employee Account" : "Reject & Delete Registration"}
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Edit Department, Position & Work Schedule Modal */}
      {editingEmp && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white rounded-panel shadow-modal max-w-lg w-full border border-slate-200 p-6 space-y-4 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div className="flex items-center gap-2">
                <Building2 className="w-5 h-5 text-primary-600" />
                <h3 className="font-bold text-gray-900 text-base">Edit Role & Work Schedule</h3>
              </div>
              <button
                onClick={() => setEditingEmp(null)}
                className="p-1 text-gray-400 hover:text-gray-600 rounded-md hover:bg-gray-100"
              >
                <X size={18} />
              </button>
            </div>

            <p className="text-xs text-gray-500">
              Updating details & shift schedule for <strong className="text-gray-900">{editingEmp.full_name}</strong> ({editingEmp.email})
            </p>

            <form onSubmit={handleSaveEmpEdit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Department / Office
                  </label>
                  {departmentsList.length > 0 ? (
                    <select
                      value={editDept}
                      onChange={(e) => setEditDept(e.target.value)}
                      className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-500 focus:border-transparent text-sm bg-white"
                    >
                      <option value="">-- Select department --</option>
                      {[...new Set([...departmentsList.map(d => d.name), editDept].filter(Boolean))].map((name) => (
                        <option key={name} value={name}>{name}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={editDept}
                      onChange={(e) => setEditDept(e.target.value)}
                      placeholder="e.g. Treasury, RHU..."
                      className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-500 text-sm"
                    />
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Position / Designation
                  </label>
                  <input
                    type="text"
                    value={editPos}
                    onChange={(e) => setEditPos(e.target.value)}
                    placeholder="e.g. Nurse, Guard..."
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-500 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Employment Status
                  </label>
                  <select
                    value={editEmploymentStatus}
                    onChange={(e) => {
                      const next = e.target.value
                      setEditEmploymentStatus(next)
                      if (!isContractEmploymentStatus(next)) {
                        setEditContractEndDate('')
                      }
                    }}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-500 focus:border-transparent text-sm bg-white"
                  >
                    <option value="">-- Not set --</option>
                    {EMPLOYMENT_STATUS_OPTIONS.map((st) => (
                      <option key={st} value={st}>{st}</option>
                    ))}
                  </select>
                </div>

                {isContractEmploymentStatus(editEmploymentStatus) && (
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">
                      Contract End Date <span className="text-slate-400 font-normal">(optional)</span>
                    </label>
                    <input
                      type="date"
                      value={editContractEndDate}
                      onChange={(e) => setEditContractEndDate(e.target.value)}
                      className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-500 focus:border-transparent text-sm bg-white"
                    />
                  </div>
                )}
              </div>

              {/* Staff Schedule Presets */}
              <div className="border-t border-gray-100 pt-3 space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-gray-800 flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-primary-600" /> Staff Shift Schedule
                  </label>
                  <span className="text-[11px] font-semibold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-200">
                    {getScheduleBadgeText(editSchedule)}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {Object.values(SCHEDULE_PRESETS).map((preset) => (
                    <button
                      key={preset.key}
                      type="button"
                      onClick={() => applySchedulePreset(preset.key)}
                      className={`p-2 rounded-md border text-left transition-all cursor-pointer ${
                        editSchedule.preset === preset.key
                          ? 'border-primary-600 bg-primary-50 text-primary-900 ring-1 ring-primary-500'
                          : 'border-gray-200 hover:bg-gray-50 text-gray-700'
                      }`}
                    >
                      <p className="text-xs font-bold leading-tight">{preset.name}</p>
                      <p className="text-[10px] text-gray-500 mt-0.5 leading-tight">{preset.description}</p>
                    </button>
                  ))}
                </div>

                {/* Individual Shift Toggles & Time Windows */}
                <div className="space-y-2 bg-gray-50 p-3 rounded-lg border border-gray-200">
                  {[
                    { key: 'morning', label: 'Morning Shift', icon: <Sun className="w-3.5 h-3.5 text-amber-500" /> },
                    { key: 'afternoon', label: 'Afternoon Shift', icon: <Sunset className="w-3.5 h-3.5 text-orange-500" /> },
                    { key: 'night', label: 'Night Shift', icon: <Moon className="w-3.5 h-3.5 text-indigo-600" /> }
                  ].map(({ key, label, icon }) => {
                    const shift = editSchedule[key]
                    return (
                      <div key={key} className="flex flex-wrap items-center justify-between gap-2 bg-white p-2 rounded border border-gray-200">
                        <label className="flex items-center gap-2 text-xs font-semibold text-gray-800 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={!!shift.enabled}
                            onChange={(e) => updateShiftField(key, 'enabled', e.target.checked)}
                            className="rounded border-gray-300 text-primary-600 focus:ring-primary-500"
                          />
                          {icon}
                          <span>{label}</span>
                        </label>
                        {shift.enabled ? (
                          <div className="flex items-center gap-1.5 text-xs">
                            <input
                              type="time"
                              value={shift.start}
                              onChange={(e) => updateShiftField(key, 'start', e.target.value)}
                              className="px-2 py-1 border border-gray-300 rounded text-xs"
                            />
                            <span className="text-gray-400">to</span>
                            <input
                              type="time"
                              value={shift.end}
                              onChange={(e) => updateShiftField(key, 'end', e.target.value)}
                              className="px-2 py-1 border border-gray-300 rounded text-xs"
                            />
                          </div>
                        ) : (
                          <span className="text-[11px] text-gray-400 italic">Not scheduled</span>
                        )}
                      </div>
                    )
                  })}
                </div>

                {/* CSC Form 48 Official Hours Labels */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                      DTR Regular Days Hours
                    </label>
                    <input
                      type="text"
                      value={editSchedule.regular_days_label || ''}
                      onChange={(e) => setEditSchedule(prev => ({ ...prev, regular_days_label: e.target.value }))}
                      placeholder="1:00-5:00PM; 6:00-10:00PM"
                      className="w-full px-3 py-1.5 border border-gray-300 rounded-md text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                      DTR Saturdays (Optional)
                    </label>
                    <input
                      type="text"
                      value={editSchedule.saturdays_label || ''}
                      onChange={(e) => setEditSchedule(prev => ({ ...prev, saturdays_label: e.target.value }))}
                      placeholder="e.g. Same / On-Call"
                      className="w-full px-3 py-1.5 border border-gray-300 rounded-md text-xs"
                    />
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingEmp(null)}
                  className="px-4 py-2 border border-gray-300 rounded-md text-xs font-bold text-gray-700 hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-4 py-2 bg-primary-600 hover:bg-primary-700 text-white rounded-md text-xs font-bold disabled:opacity-50 transition-colors shadow-sm"
                >
                  {savingEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog request={confirmReq} onClose={() => setConfirmReq(null)} />
    </div>
  )
}
