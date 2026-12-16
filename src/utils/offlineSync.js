import { supabase } from '../lib/supabase'
import { classifyRecordSession, normalizeSchedule } from './scheduleUtils'

const QUEUE_KEY = 'malimono_offline_attendance_queue_v1'
const STAFF_CACHE_KEY = 'malimono_staff_cache_v1'
const ATTENDANCE_CACHE_PREFIX = 'malimono_attendance_cache_v1_'

let syncInProgress = false

export function isNetworkError(err) {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true
  const msg = String(err?.message || err || '').toLowerCase()
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed') ||
    msg.includes('fetch') && msg.includes('abort') ||
    msg.includes('err_internet_disconnected') ||
    msg.includes('timeout')
  )
}

export function getOfflineQueue() {
  try {
    const raw = localStorage.getItem(QUEUE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function saveOfflineQueue(queue) {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(queue))
  } catch (e) {
    console.error('Failed to persist offline queue:', e)
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('offline-queue-updated', { detail: { count: queue.length, queue } }))
  }
}

export function enqueueOfflineScan(entry) {
  const queue = getOfflineQueue()
  const item = {
    local_id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    qr_token: entry.qr_token,
    action: entry.action || 'TIME IN',
    latitude: entry.latitude ?? null,
    longitude: entry.longitude ?? null,
    location_name: entry.location_name || null,
    scanned_at: entry.scanned_at || new Date().toISOString(),
    employee_name: entry.employee_name || 'Employee',
    session_hint: entry.session_hint || '',
    created_ms: Date.now()
  }
  queue.push(item)
  saveOfflineQueue(queue)
  return item
}

export async function refreshStaffCache() {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return getCachedStaff()
  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('status', 'approved')
    if (error) throw error
    if (Array.isArray(data)) {
      const compact = data.map(p => ({
        id: p.id,
        full_name: p.full_name,
        qr_token: p.qr_token,
        role: p.role,
        status: p.status,
        work_schedule: p.work_schedule ?? null,
        department: p.department || '',
        position: p.position || ''
      }))
      localStorage.setItem(STAFF_CACHE_KEY, JSON.stringify({ updated_at: Date.now(), profiles: compact }))
      return compact
    }
  } catch (e) {
    console.warn('Staff cache refresh skipped:', e?.message || e)
  }
  return getCachedStaff()
}

export function getCachedStaff() {
  try {
    const raw = localStorage.getItem(STAFF_CACHE_KEY)
    const parsed = raw ? JSON.parse(raw) : null
    return Array.isArray(parsed?.profiles) ? parsed.profiles : []
  } catch {
    return []
  }
}

export function cacheAttendanceList(keySuffix, records) {
  try {
    localStorage.setItem(`${ATTENDANCE_CACHE_PREFIX}${keySuffix}`, JSON.stringify(records || []))
  } catch {
    // Ignore storage quota errors
  }
}

export function getCachedAttendanceList(keySuffix) {
  try {
    const raw = localStorage.getItem(`${ATTENDANCE_CACHE_PREFIX}${keySuffix}`)
    const parsed = raw ? JSON.parse(raw) : null
    return Array.isArray(parsed) ? parsed : null
  } catch {
    return null
  }
}

export function lookupCachedEmployeeByToken(token) {
  const staff = getCachedStaff()
  return staff.find(p => p.qr_token === token) || null
}

/**
 * Attempts live RPC submission; if offline or network drops, queues into localStorage.
 */
export async function submitAttendanceWithOfflineFallback({
  token,
  mode,
  latitude,
  longitude,
  locationName
}) {
  const scannedAt = new Date().toISOString()

  // Online fast path
  if (typeof navigator === 'undefined' || navigator.onLine) {
    try {
      const rpcParams = {
        p_qr_token: token,
        p_action: mode,
        p_latitude: latitude ?? null,
        p_longitude: longitude ?? null,
        p_location_name: locationName || null
      }

      const { data, error: rpcError } = await supabase.rpc('record_attendance', rpcParams)
      if (rpcError) {
        if (!isNetworkError(rpcError)) {
          throw rpcError
        }
        // Network failure -> drop through to offline queue
      } else {
        return { offline: false, data }
      }
    } catch (err) {
      if (!isNetworkError(err)) {
        throw err
      }
    }
  }

  // Offline queueing path
  const cachedEmp = lookupCachedEmployeeByToken(token)
  const cachedStaff = getCachedStaff()

  // If we have a local staff cache, validate unknown tokens immediately
  if (cachedStaff.length > 0 && !cachedEmp) {
    return {
      offline: true,
      data: {
        success: false,
        error: 'Invalid QR code (not found in cached staff directory)'
      }
    }
  }

  if (cachedEmp && cachedEmp.role === 'admin') {
    return {
      offline: true,
      data: {
        success: false,
        error: 'Admin accounts do not log attendance'
      }
    }
  }

  // Fallback format validation if staff cache is empty
  if (!cachedEmp && !/^[0-9a-fA-F]{64}$/.test(token)) {
    return {
      offline: true,
      data: {
        success: false,
        error: 'Invalid QR code format'
      }
    }
  }

  const sched = normalizeSchedule(cachedEmp?.work_schedule)
  const sessionHint = classifyRecordSession({ time_in: scannedAt }, sched)

  const queuedItem = enqueueOfflineScan({
    qr_token: token,
    action: mode,
    latitude,
    longitude,
    location_name: locationName,
    scanned_at: scannedAt,
    employee_name: cachedEmp?.full_name || 'Employee',
    session_hint: sessionHint
  })

  return {
    offline: true,
    queuedItem,
    data: {
      success: true,
      is_offline_queued: true,
      action: mode,
      session: sessionHint,
      name: cachedEmp?.full_name || 'Employee (Offline Queue)',
      location: locationName,
      timestamp: scannedAt,
      message: 'No internet — saved to offline storage and will auto-sync when Wi-Fi returns.'
    }
  }
}

/**
 * Drains queued offline attendance scans sequentially into Supabase RPC.
 */
export async function syncOfflineQueue() {
  if (syncInProgress) return { synced: 0, remaining: getOfflineQueue().length }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { synced: 0, remaining: getOfflineQueue().length }
  }

  const queue = getOfflineQueue()
  if (queue.length === 0) return { synced: 0, remaining: 0 }

  syncInProgress = true
  let syncedCount = 0

  try {
    const sorted = [...queue].sort((a, b) => new Date(a.scanned_at) - new Date(b.scanned_at))
    const remaining = []

    for (let i = 0; i < sorted.length; i++) {
      const item = sorted[i]
      try {
        const { data, error } = await supabase.rpc('record_attendance', {
          p_qr_token: item.qr_token,
          p_latitude: item.latitude,
          p_longitude: item.longitude,
          p_action: item.action,
          p_location_name: item.location_name,
          p_scanned_at: item.scanned_at
        })

        if (error) {
          if (isNetworkError(error)) {
            // Stop and keep this + all later items
            remaining.push(...sorted.slice(i))
            break
          }
          console.warn('Dropped rejected offline scan during sync:', item, error)
          continue
        }

        if (data?.success) {
          syncedCount++
        } else {
          // Business rejection (e.g. invalid QR or duplicate rule) - don't block later queue items
          console.warn('Offline scan rejected by server:', item, data?.error)
        }
      } catch (err) {
        if (isNetworkError(err)) {
          remaining.push(...sorted.slice(i))
          break
        }
        console.warn('Unexpected offline sync error for item:', item, err)
      }
    }

    saveOfflineQueue(remaining)

    if (syncedCount > 0 && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('attendance-synced', { detail: { syncedCount, remaining: remaining.length } }))
    }

    return { synced: syncedCount, remaining: remaining.length }
  } finally {
    syncInProgress = false
  }
}
