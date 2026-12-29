import { useEffect, useMemo, useState } from 'react'
import {
  Building2,
  Plus,
  Trash2,
  RefreshCw,
  Shield,
  AlertCircle,
  CheckCircle,
  Users
} from 'lucide-react'
import { ConfirmDialog } from '../components/ConfirmDialog'
import {
  fetchDepartments,
  createDepartment,
  deleteDepartment,
  fetchDepartmentUsageCounts
} from '../utils/departments'

export function AdminDepartments() {
  const [departments, setDepartments] = useState([])
  const [usageCounts, setUsageCounts] = useState({})
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState({ type: '', text: '' })
  const [confirmReq, setConfirmReq] = useState(null)
  const [nameInput, setNameInput] = useState('')
  const [saving, setSaving] = useState(false)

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
    if (!trimmed) {
      flash('Enter a department / office name.', 'error')
      return
    }
    setSaving(true)
    try {
      const { data, error } = await createDepartment(trimmed)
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
        flash(`Department "${trimmed}" added — it is now selectable on the registration form.`)
      }
    } catch (err) {
      console.error('Add department failed:', err)
      flash('Failed to add department: ' + (err?.message || 'unknown error'), 'error')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = (dept) => {
    const staffCount = usageCounts[dept.name] || 0
    setConfirmReq({
      title: 'Remove Department',
      message: staffCount > 0
        ? `Remove "${dept.name}" from the choices? ${staffCount} staff member${staffCount > 1 ? 's are' : ' is'} currently assigned to it — their records keep this name, but it will no longer appear for new registrations.`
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
              Maintain the list employees choose from when registering — the signup Department / Office dropdown reflects everything you add here.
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
        <form onSubmit={handleAdd} className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
          <div className="flex-1">
            <label className="block text-xs font-semibold text-gray-700 mb-1.5">Department / Office Name</label>
            <input
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-500 focus:border-transparent text-sm"
              placeholder="e.g. Municipal Treasury Office"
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
            No departments yet. Add the municipal offices above so new registrations can pick them from a dropdown instead of typing free text.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-gray-100 text-gray-700">
                  <th className="py-2 px-3 text-left font-bold">Department / Office</th>
                  <th className="py-2 px-3 text-center font-bold">Assigned Staff</th>
                  <th className="py-2 px-3 text-center font-bold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {departments.map((dept) => {
                  const count = usageCounts[dept.name] || 0
                  return (
                    <tr key={dept.id} className="hover:bg-gray-50">
                      <td className="py-2 px-3 font-semibold text-gray-900">{dept.name}</td>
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
                        <button
                          onClick={() => handleDelete(dept)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-rose-700 bg-rose-50 border border-rose-200 hover:bg-rose-100 text-[11px] font-bold transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Remove
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmDialog request={confirmReq} onClose={() => setConfirmReq(null)} />
    </div>
  )
}
