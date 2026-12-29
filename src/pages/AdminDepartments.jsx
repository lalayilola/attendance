import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import {
  Building2,
  Plus,
  Trash2,
  Shield,
  AlertCircle,
  CheckCircle,
  Users,
  UserCheck,
  Edit3,
  X,
  Search
} from 'lucide-react'
import { ConfirmDialog } from '../components/ConfirmDialog'
import {
  PageHeader,
  StatusBadge,
  Button,
  Input,
  LoadingState,
  EmptyState,
  TableContainer,
  Table,
  TableHead,
  TableBody,
  TableRow,
  TableHeaderCell,
  TableCell,
} from '../components/ui'
import {
  fetchDepartments,
  createDepartment,
  updateDepartment,
  deleteDepartment,
  fetchDepartmentUsageCounts
} from '../utils/departments'

export function AdminDepartments() {
  const [departments, setDepartments] = useState([])
  const [usageCounts, setUsageCounts] = useState({})
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState({ type: '', text: '' })
  const [confirmReq, setConfirmReq] = useState(null)

  // Create form: department name + required in-charge details
  const [nameInput, setNameInput] = useState('')
  const [inChargeNameInput, setInChargeNameInput] = useState('')
  const [inChargePositionInput, setInChargePositionInput] = useState('')
  const [saving, setSaving] = useState(false)

  // Edit modal for existing department in-charge details
  const [editingDept, setEditingDept] = useState(null)
  const [editName, setEditName] = useState('')
  const [editInChargeName, setEditInChargeName] = useState('')
  const [editInChargePosition, setEditInChargePosition] = useState('')
  const [savingEdit, setSavingEdit] = useState(false)

  // Department detail modal (in charge + staff roster)
  const [selectedDept, setSelectedDept] = useState(null)
  const [deptStaff, setDeptStaff] = useState([])
  const [deptStaffLoading, setDeptStaffLoading] = useState(false)
  const [deptStaffSearch, setDeptStaffSearch] = useState('')

  const flash = (text, type = 'success') => {
    setNotice({ type, text })
    setTimeout(() => setNotice({ type: '', text: '' }), 5000)
  }

  const loadAll = async () => {
    setLoading(true)
    try {
      const [list, counts] = await Promise.all([
        fetchDepartments(),
        fetchDepartmentUsageCounts()
      ])
      setDepartments(list)
      setUsageCounts(counts)
    } catch (err) {
      console.error('Failed to load departments:', err)
      flash('Failed to load departments. Make sure update_holidays_leaves_corrections.sql was run in Supabase.', 'error')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadAll()
  }, [])

  const handleAdd = async (e) => {
    e.preventDefault()
    const trimmed = nameInput.trim()
    const charge = inChargeNameInput.trim()
    const chargePos = inChargePositionInput.trim()

    if (!trimmed) {
      flash('Enter a department / office name.', 'error')
      return
    }
    if (!charge || !chargePos) {
      flash('Every department needs its In-Charge name and position before it can be saved.', 'error')
      return
    }

    setSaving(true)
    try {
      const { data, error } = await createDepartment(trimmed, charge, chargePos)
      if (error) {
        if (String(error.message).includes('duplicate key')) {
          flash(`"${trimmed}" already exists.`, 'error')
        } else {
          throw error
        }
      } else {
        setDepartments(prev =>
          [...prev, data].sort((a, b) => a.name.localeCompare(b.name))
        )
        setNameInput('')
        setInChargeNameInput('')
        setInChargePositionInput('')
        flash(`Department "${trimmed}" added with ${charge} (${chargePos}) as In Charge — it now appears on the registration dropdown and auto-fills DTRs for its staff.`)
      }
    } catch (err) {
      console.error('Add department failed:', err)
      flash('Failed to add department: ' + (err?.message || 'unknown error'), 'error')
    } finally {
      setSaving(false)
    }
  }

  const openEditModal = (dept) => {
    setEditingDept(dept)
    setEditName(dept.name || '')
    setEditInChargeName(dept.in_charge_name || '')
    setEditInChargePosition(dept.in_charge_position || '')
  }

  const handleSaveEdit = async (e) => {
    e.preventDefault()
    if (!editingDept) return
    const charge = editInChargeName.trim()
    const chargePos = editInChargePosition.trim()
    if (!charge || !chargePos) {
      flash('In-Charge name and position are required.', 'error')
      return
    }
    setSavingEdit(true)
    try {
      const { data, error } = await updateDepartment(editingDept.id, {
        name: editName,
        inChargeName: charge,
        inChargePosition: chargePos
      })
      if (error) throw error
      const updated = data || {
        ...editingDept,
        name: editName.trim(),
        in_charge_name: charge,
        in_charge_position: chargePos
      }
      setDepartments(prev =>
        [...prev.map(d => (d.id === editingDept.id ? updated : d))].sort((a, b) => a.name.localeCompare(b.name))
      )
      setEditingDept(null)
      flash(`Updated In Charge for "${editName.trim() || editingDept.name}" — future DTRs for this department will use it.`)
    } catch (err) {
      console.error('Update department failed:', err)
      flash('Failed to update department: ' + (err?.message || 'unknown error'), 'error')
    } finally {
      setSavingEdit(false)
    }
  }

  const openDeptDetail = async (dept) => {
    setSelectedDept(dept)
    setDeptStaff([])
    setDeptStaffSearch('')
    setDeptStaffLoading(true)
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, full_name, position, role, status, email')
        .eq('department', dept.name)
        .order('full_name', { ascending: true })
      if (!error) setDeptStaff(data || [])
    } catch (err) {
      console.warn('Failed to load department staff:', err?.message || err)
    } finally {
      setDeptStaffLoading(false)
    }
  }

  const handleDelete = (dept) => {
    const staffCount = usageCounts[dept.name] || 0
    setConfirmReq({
      title: 'Remove Department',
      message: staffCount > 0
        ? `Remove "${dept.name}" from the choices? ${staffCount} staff member${staffCount > 1 ? 's are' : ' is'} currently assigned to it — their records keep this name, but it will no longer appear for new registrations and DTRs for them will print a blank In Charge until reassigned.`
        : `Remove "${dept.name}" from the registration choices?`,
      confirmLabel: 'Remove Department',
      tone: 'danger',
      onConfirm: async () => {
        const { error } = await deleteDepartment(dept.id)
        if (error) {
          flash('Failed to remove department: ' + error.message, 'error')
          return
        }
        setDepartments(prev => prev.filter(d => d.id !== dept.id))
        flash(`Department "${dept.name}" removed.`)
      }
    })
  }

  const totalStaff = useMemo(
    () => Object.values(usageCounts).reduce((sum, n) => sum + n, 0),
    [usageCounts]
  )

  const filteredDeptStaff = useMemo(() => {
    const q = deptStaffSearch.trim().toLowerCase()
    if (!q) return deptStaff
    return deptStaff.filter((s) =>
      s.full_name?.toLowerCase().includes(q) ||
      s.position?.toLowerCase().includes(q) ||
      s.email?.toLowerCase().includes(q) ||
      s.role?.toLowerCase().includes(q) ||
      s.status?.toLowerCase().includes(q)
    )
  }, [deptStaff, deptStaffSearch])

  useEffect(() => {
    if (!selectedDept && !editingDept) return
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (selectedDept) setSelectedDept(null)
        if (editingDept) setEditingDept(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selectedDept, editingDept])

  return (
    <div className="space-y-4 sm:space-y-5 animate-fade-in">
      {/* Unified Sub-Header */}
      <PageHeader
        badge="Administrator Portal"
        badgeIcon={Shield}
        title="Departments & Offices"
        subtitle="Each department requires its In-Charge official — these details auto-fill the DTR signatory block for that department's employees."
      />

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

      {/* Add form */}
      <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-5 sm:p-6">
        <h2 className="text-base sm:text-lg font-bold text-gray-900 mb-4 flex items-center gap-2">
          <Plus className="w-4.5 h-4.5 text-primary-600" /> Add a Department / Office
        </h2>
        <form onSubmit={handleAdd} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1.5">
              Department / Office Name <span className="text-rose-600">*</span>
            </label>
            <input
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-500 focus:border-transparent text-sm"
              placeholder="e.g. Municipal Treasury Office"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1.5">
              In-Charge Name <span className="text-rose-600">*</span>
            </label>
            <input
              type="text"
              value={inChargeNameInput}
              onChange={(e) => setInChargeNameInput(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-500 focus:border-transparent text-sm"
              placeholder="e.g. Clifford Epis"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1.5">
              In-Charge Position / Designation <span className="text-rose-600">*</span>
            </label>
            <input
              type="text"
              value={inChargePositionInput}
              onChange={(e) => setInChargePositionInput(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-500 focus:border-transparent text-sm"
              placeholder="e.g. HR Manager"
              required
            />
          </div>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center justify-center gap-2 bg-primary-600 text-white px-5 py-2.5 rounded-md font-bold text-xs sm:text-sm hover:bg-primary-700 transition-colors disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            {saving ? 'ADDING...' : 'ADD DEPARTMENT'}
          </button>
        </form>
        <p className="text-[11px] text-gray-500 mt-3">
          A department cannot be saved without its In-Charge official — the DTR form for employees of this department will print that name and designation under the signature line automatically.
        </p>
      </div>

      {/* Directory list */}
      <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-5 sm:p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base sm:text-lg font-bold text-gray-900 flex items-center gap-2">
            <Building2 className="w-4.5 h-4.5 text-indigo-600" /> Department Directory
          </h2>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-bold bg-gray-100 text-gray-700 border border-gray-200">
            <Users className="w-3.5 h-3.5" /> {totalStaff} staff assigned overall
          </span>
        </div>

        {loading ? (
          <div className="space-y-2">
            {[...Array(4)].map((_, i) => (
              <div key={i} className="h-12 bg-gray-100 rounded-md animate-pulse" />
            ))}
          </div>
        ) : departments.length === 0 ? (
          <p className="text-xs text-gray-500">
            No departments yet. Add the municipal offices above (with their In-Charge officials) so new registrations can pick them from a dropdown and DTRs fill themselves.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-gray-100 text-gray-700">
                  <th className="py-2 px-3 text-left font-bold">Department / Office</th>
                  <th className="py-2 px-3 text-left font-bold">In Charge</th>
                  <th className="py-2 px-3 text-center font-bold">Assigned Staff</th>
                  <th className="py-2 px-3 text-center font-bold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {departments.map((dept) => {
                  const count = usageCounts[dept.name] || 0
                  const hasInCharge = Boolean(dept.in_charge_name && dept.in_charge_position)
                  return (
                    <tr
                      key={dept.id}
                      onClick={() => openDeptDetail(dept)}
                      className="hover:bg-gray-50 cursor-pointer transition-colors"
                      title="View In Charge and staff for this department"
                    >
                      <td className="py-2 px-3 font-semibold text-gray-900">{dept.name}</td>
                      <td className="py-2 px-3">
                        {hasInCharge ? (
                          <div className="flex items-center gap-1.5">
                            <UserCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            <div className="min-w-0">
                              <p className="font-bold text-gray-900 leading-tight">{dept.in_charge_name}</p>
                              <p className="text-[11px] text-gray-500">{dept.in_charge_position}</p>
                            </div>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-200">
                            <AlertCircle className="w-3 h-3" /> Set In Charge
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-3 text-center">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                          count > 0
                            ? 'bg-primary-50 text-primary-700 border-primary-200'
                            : 'bg-gray-50 text-gray-500 border-gray-200'
                        }`}>
                          {count} staff
                        </span>
                      </td>
                      <td className="py-2 px-3 text-center">
                        <div className="inline-flex items-center gap-1.5 justify-center">
                          <button
                            onClick={(e) => { e.stopPropagation(); openEditModal(dept) }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-primary-700 bg-primary-50 border border-primary-200 hover:bg-primary-100 text-[11px] font-bold transition-colors"
                            title="Edit department name or In-Charge details"
                          >
                            <Edit3 className="w-3.5 h-3.5" /> Edit
                          </button>
                          <button
                            onClick={(e) => { e.stopPropagation(); handleDelete(dept) }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-rose-700 bg-rose-50 border border-rose-200 hover:bg-rose-100 text-[11px] font-bold transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" /> Remove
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

      {/* Department detail modal: In Charge + searchable staff roster */}
      {selectedDept && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${selectedDept.name} department overview`}
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedDept(null)
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px] animate-fade-in"
        >
          <div className="bg-white rounded-panel shadow-modal border border-slate-200 w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="flex items-center justify-between gap-3 px-5 sm:px-6 py-4 bg-primary-700 border-b border-primary-800 text-white shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-control bg-white/15 flex items-center justify-center shrink-0">
                  <Building2 className="w-5 h-5 text-white" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base sm:text-lg font-bold tracking-tight truncate">{selectedDept.name}</h3>
                  <p className="text-xs text-primary-100">Department overview, In-Charge official, and assigned staff directory</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDept(null)}
                className="p-1.5 rounded-control text-white/90 hover:bg-white/15 transition-colors shrink-0"
                title="Close"
                aria-label="Close department overview"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="p-5 sm:p-6 space-y-5 overflow-y-auto flex-1">
              {/* Overview Summary Row */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                <div className="md:col-span-2 ui-card p-4 border-l-4 border-l-primary-700">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
                    In-Charge Official (DTR Signatory)
                  </p>
                  {selectedDept.in_charge_name && selectedDept.in_charge_position ? (
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-control bg-primary-50 border border-primary-200 text-primary-700 font-bold flex items-center justify-center text-sm shrink-0">
                        {selectedDept.in_charge_name[0]?.toUpperCase() || 'I'}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm sm:text-base font-bold text-slate-900 leading-tight truncate">
                          {selectedDept.in_charge_name}
                        </p>
                        <p className="text-xs text-slate-600 mt-0.5 truncate">
                          {selectedDept.in_charge_position}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs font-medium text-amber-800 flex items-center gap-1.5">
                      <AlertCircle className="w-4 h-4 shrink-0 text-amber-600" />
                      No In Charge set — DTRs for this department print a blank signatory until you add one.
                    </p>
                  )}
                </div>

                <div className="ui-card p-4 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Assigned Staff
                    </p>
                    <p className="text-2xl font-bold text-slate-900 tabular-nums mt-0.5">
                      {deptStaff.length}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {deptStaff.filter(s => s.status === 'approved').length} approved · {deptStaff.filter(s => s.status !== 'approved').length} pending
                    </p>
                  </div>
                  <div className="w-10 h-10 rounded-control bg-emerald-50 border border-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                    <Users className="w-5 h-5" />
                  </div>
                </div>
              </div>

              {/* Staff Roster + Search Bar */}
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-primary-600" />
                    <h4 className="text-sm font-semibold text-slate-900">
                      Staff Roster
                    </h4>
                    <StatusBadge status="neutral" className="tabular-nums">
                      {filteredDeptStaff.length} of {deptStaff.length}
                    </StatusBadge>
                  </div>

                  <div className="relative w-full sm:w-72">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <Input
                      size="sm"
                      type="text"
                      value={deptStaffSearch}
                      onChange={(e) => setDeptStaffSearch(e.target.value)}
                      placeholder="Search name, position, or email..."
                      aria-label="Search assigned staff"
                      className="pl-9 pr-8"
                    />
                    {deptStaffSearch && (
                      <button
                        type="button"
                        onClick={() => setDeptStaffSearch('')}
                        aria-label="Clear search"
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded text-slate-400 hover:text-slate-700"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {deptStaffLoading ? (
                  <LoadingState message="Loading assigned staff..." />
                ) : deptStaff.length === 0 ? (
                  <EmptyState
                    icon={Users}
                    title="No employees assigned yet"
                    description="Employees who register or are updated to this department will appear here."
                  />
                ) : filteredDeptStaff.length === 0 ? (
                  <EmptyState
                    icon={Search}
                    title="No matching staff found"
                    description={`No employees in ${selectedDept.name} matched "${deptStaffSearch}".`}
                    action={
                      <Button variant="secondary" size="sm" onClick={() => setDeptStaffSearch('')}>
                        Clear Search
                      </Button>
                    }
                  />
                ) : (
                  <TableContainer>
                    <Table>
                      <TableHead>
                        <TableRow className="hover:bg-transparent">
                          <TableHeaderCell>Employee</TableHeaderCell>
                          <TableHeaderCell>Position</TableHeaderCell>
                          <TableHeaderCell className="text-center">Role</TableHeaderCell>
                          <TableHeaderCell className="text-center">Status</TableHeaderCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {filteredDeptStaff.map((staff) => (
                          <TableRow key={staff.id}>
                            <TableCell>
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div className="w-8 h-8 rounded-control bg-primary-50 border border-primary-100 text-primary-700 font-bold text-xs flex items-center justify-center shrink-0">
                                  {staff.full_name ? staff.full_name[0].toUpperCase() : 'U'}
                                </div>
                                <div className="min-w-0">
                                  <p className="font-semibold text-slate-900 leading-tight truncate">
                                    {staff.full_name}
                                  </p>
                                  <p className="text-[11px] text-slate-500 truncate mt-0.5">
                                    {staff.email}
                                  </p>
                                </div>
                              </div>
                            </TableCell>
                            <TableCell className="text-slate-600">
                              {staff.position || <span className="text-slate-400">No position set</span>}
                            </TableCell>
                            <TableCell className="text-center">
                              <StatusBadge status={staff.role === 'admin' ? 'primary' : 'neutral'} className="capitalize">
                                {staff.role === 'admin' ? 'Admin' : 'Employee'}
                              </StatusBadge>
                            </TableCell>
                            <TableCell className="text-center">
                              <StatusBadge status={staff.status === 'approved' ? 'approved' : 'pending'} className="capitalize">
                                {staff.status === 'approved' ? 'Approved' : 'Pending'}
                              </StatusBadge>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TableContainer>
                )}
              </div>
            </div>

            {/* Footer Actions */}
            <div className="px-5 sm:px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <Button
                variant="danger-outline"
                size="sm"
                onClick={() => { const dept = selectedDept; setSelectedDept(null); handleDelete(dept) }}
              >
                <Trash2 className="w-3.5 h-3.5" /> Remove Department
              </Button>
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setSelectedDept(null)}
                >
                  Close
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => { const dept = selectedDept; setSelectedDept(null); openEditModal(dept) }}
                >
                  <Edit3 className="w-3.5 h-3.5" /> Edit Department
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Edit department / in-charge modal */}
      {editingDept && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Edit Department and In Charge"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingDept(null)
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px] animate-fade-in"
        >
          <div className="bg-white rounded-panel shadow-modal border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-primary-800 bg-primary-700 text-white">
              <h3 className="text-sm sm:text-base font-semibold tracking-tight">Edit Department & In Charge</h3>
              <button
                type="button"
                onClick={() => setEditingDept(null)}
                className="p-1.5 rounded-control text-white/90 hover:bg-white/15 transition-colors"
                title="Close"
                aria-label="Close edit dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1.5">Department / Office Name</label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-500 focus:border-transparent text-sm"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                  In-Charge Name <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  value={editInChargeName}
                  onChange={(e) => setEditInChargeName(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-500 focus:border-transparent text-sm"
                  placeholder="e.g. Clifford Epis"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                  In-Charge Position / Designation <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  value={editInChargePosition}
                  onChange={(e) => setEditInChargePosition(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-500 focus:border-transparent text-sm"
                  placeholder="e.g. HR Manager"
                  required
                />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditingDept(null)}
                  className="px-4 py-2 rounded-md border border-gray-300 text-gray-700 text-xs font-bold hover:bg-gray-50 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-4 py-2 rounded-md bg-primary-600 hover:bg-primary-700 text-white text-xs font-bold transition-colors disabled:opacity-50"
                >
                  {savingEdit ? 'SAVING...' : 'SAVE CHANGES'}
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
