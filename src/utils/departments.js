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

/** Creates a department with its required in-charge details; callers surface duplicate-name errors. */
export async function createDepartment(name, inChargeName, inChargePosition) {
  const trimmed = String(name || '').trim()
  const charge = String(inChargeName || '').trim()
  const chargePos = String(inChargePosition || '').trim()
  if (!trimmed) return { data: null, error: { message: 'Department name is required' } }
  if (!charge || !chargePos) {
    return { data: null, error: { message: 'In-charge name and position are required' } }
  }
  const { data, error } = await supabase
    .from('departments')
    .insert({
      name: trimmed,
      in_charge_name: charge,
      in_charge_position: chargePos
    })
    .select()
    .single()
  return { data, error }
}

/** Updates a department's in-charge details (and optionally its name). */
export async function updateDepartment(id, { name, inChargeName, inChargePosition }) {
  const patch = {}
  if (typeof name === 'string' && name.trim()) patch.name = name.trim()
  if (typeof inChargeName === 'string') patch.in_charge_name = inChargeName.trim()
  if (typeof inChargePosition === 'string') patch.in_charge_position = inChargePosition.trim()
  const { data, error } = await supabase
    .from('departments')
    .update(patch)
    .eq('id', id)
    .select()
    .single()
  return { data, error }
}

/** Looks up a department row by exact name (used for DTR in-charge autofill). */
export async function fetchDepartmentByName(name) {
  const trimmed = String(name || '').trim()
  if (!trimmed) return null
  try {
    const { data, error } = await supabase
      .from('departments')
      .select('id, name, in_charge_name, in_charge_position')
      .eq('name', trimmed)
      .maybeSingle()
    if (error) return null
    return data || null
  } catch {
    return null
  }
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
