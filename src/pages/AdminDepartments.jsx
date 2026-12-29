import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import {
  Building2,
  Plus,
  Trash2,
  RefreshCw,
  Shield,
  AlertCircle,
  CheckCircle,
  Users,
  UserCheck,
  Edit3,
  X
} from 'lucide-react'
import { ConfirmDialog } from '../components/ConfirmDialog'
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

  return (
    <div className="space-y-4 sm:space-y-5 animate-fade-in">
      {/* Header */}
      <div className="bg-gradient-to-r from-indigo-600 to-blue-700 rounded-lg px-4 py-3 sm:px-5 sm:py-3.5 text-white shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-white/20 uppercase tracking-wider">
              <Shield size={11} /> Administrator Portal
            </span>
            <h1 className="text-lg sm:text-xl lg:text-2xl font-bold tracking-tight leading-snug mt-1">
              Departments & Offices
            </h1>
            <p className="text-indigo-100 text-xs mt-0.5">
              Each department requires its In-Charge official — these details auto-fill the DTR signatory block for that department's employees.
            </p>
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

      {/* Department detail modal: In Charge + staff roster */}
      {selectedDept && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 animate-fade-in">
          <div className="bg-white rounded-xl shadow-2xl border border-gray-200 w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200 bg-indigo-600 text-white sticky top-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <Building2 className="w-5 h-5 shrink-0" />
                <div className="min-w-0">
                  <h3 className="text-base font-bold tracking-tight truncate">{selectedDept.name}</h3>
                  <p className="text-[11px] text-indigo-100">Department details, In Charge, and assigned staff</p>
                </div>
              </div>
              <button
                onClick={() => setSelectedDept(null)}
                className="p-1.5 rounded-md hover:bg-white/20 transition-colors"
                title="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-5">
              {/* In Charge */}
              <div className="border border-emerald-200 bg-emerald-50/50 rounded-lg p-3.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 mb-2">In Charge</p>
                {selectedDept.in_charge_name && selectedDept.in_charge_position ? (
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-full bg-emerald-100 text-emerald-800 font-bold flex items-center justify-center shrink-0">
                      {selectedDept.in_charge_name[0]?.toUpperCase() || 'I'}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-gray-900 leading-tight">{selectedDept.in_charge_name}</p>
                      <p className="text-xs text-gray-600">{selectedDept.in_charge_position}</p>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs font-semibold text-amber-800 flex items-center gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5" /> No In Charge set — DTRs for this department print a blank signatory until you add one.
                  </p>
                )}
              </div>

              {/* Staff roster */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-primary-600" /> Assigned Staff ({deptStaff.length})
                  </p>
                </div>
                {deptStaffLoading ? (
                  <div className="space-y-2">
                    {[...Array(3)].map((_, i) => (
                      <div key={i} className="h-10 bg-gray-100 rounded-md animate-pulse" />
                    ))}
                  </div>
                ) : deptStaff.length === 0 ? (
                  <p className="text-xs text-gray-500">No employees are assigned to this department yet.</p>
                ) : (
                  <div className="divide-y divide-gray-100 border border-gray-200 rounded-lg">
                    {deptStaff.map((staff) => (
                      <div key={staff.id} className="flex items-center justify-between gap-3 px-3 py-2">
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-gray-900 truncate">{staff.full_name}</p>
                          <p className="text-[11px] text-gray-500 truncate">
                            {staff.position || 'No position set'} • {staff.email}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase bg-purple-50 text-purple-700 border border-purple-200">
                            {staff.role}
                          </span>
                          <span className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase border ${
                            staff.status === 'approved'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-amber-50 text-amber-700 border-amber-200'
                          }`}>
                            {staff.status}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Actions */}
              <div className="flex flex-wrap justify-end gap-2 pt-1">
                <button
                  onClick={() => setSelectedDept(null)}
                  className="px-4 py-2 rounded-md border border-gray-300 text-gray-700 text-xs font-bold hover:bg-gray-50 transition-colors"
                >
                  Close
                </button>
                <button
                  onClick={() => { setSelectedDept(null); openEditModal(selectedDept) }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-primary-600 hover:bg-primary-700 text-white text-xs font-bold transition-colors"
                >
                  <Edit3 className="w-3.5 h-3.5" /> Edit Department
                </button>
                <button
                  onClick={() => { const dept = selectedDept; setSelectedDept(null); handleDelete(dept) }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Remove Department
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Edit department / in-charge modal */}
      {editingDept && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 animate-fade-in">
          <div className="bg-white rounded-xl shadow-2xl border border-gray-200 w-full max-w-md overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200 bg-primary-600 text-white">
              <h3 className="text-base font-bold tracking-tight">Edit Department & In Charge</h3>
              <button
                onClick={() => setEditingDept(null)}
                className="p-1.5 rounded-md hover:bg-white/20 transition-colors"
                title="Close"
              >
                <X className="w-5 h-5" />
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
