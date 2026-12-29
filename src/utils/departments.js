import { supabase } from '../lib/supabase'

/** All departments (ordered); readable by any authenticated user via RLS. */
export async function fetchDepartments() {
  const { data, error } = await supabase
    .from('departments')
    .select('*')
    .order('name', { ascending: true })
  if (error) {
    console.warn('Failed to fetch departments (run update_holidays_leaves_corrections.sql):', error.message)
    return []
  }
  return data || []
}

/** Creates a department; callers surface duplicate-name errors. */
export async function createDepartment(name) {
  const trimmed = String(name || '').trim()
  if (!trimmed) return { data: null, error: { message: 'Department name is required' } }
  const { data, error } = await supabase
    .from('departments')
    .insert({ name: trimmed })
    .select()
    .single()
  return { data, error }
}

export async function deleteDepartment(id) {
  const { error } = await supabase
    .from('departments')
    .delete()
    .eq('id', id)
  return { error }
}

/** Counts staff per department name (for usage indicators on the admin page). */
export async function fetchDepartmentUsageCounts() {
  const { data, error } = await supabase
    .from('profiles')
    .select('department')
  if (error) return {}
  const counts = {}
  ;(data || []).forEach((p) => {
    const name = String(p?.department || '').trim()
    if (!name) return
    counts[name] = (counts[name] || 0) + 1
  })
  return counts
}
