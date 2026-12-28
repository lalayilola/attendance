import { useState, useEffect, useCallback } from 'react'
import { KeyRound, ShieldCheck, Clock, CheckCircle2, AlertCircle, X, BellRing } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'

function formatManilaDateTime(ts) {
  if (!ts) return '--:--'
  return new Date(ts).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
    timeZone: 'Asia/Manila'
  })
}

export function PinChallengePanel() {
  const { profile } = useAuth()
  const isAdmin = profile?.role === 'admin'

  // Admin state: pending PIN requests across all staff
  const [adminPendingList, setAdminPendingList] = useState([])
  // Staff state: user's own pending PIN verification
  const [myPending, setMyPending] = useState(null)
  const [pinInput, setPinInput] = useState('')
  const [verifying, setVerifying] = useState(false)
  const [pinError, setPinError] = useState('')
  const [pinSuccessMsg, setPinSuccessMsg] = useState('')

  const fetchPending = useCallback(async () => {
    if (!profile || profile.status !== 'approved') return
    try {
      if (isAdmin) {
        const { data, error } = await supabase
          .from('pending_pin_verifications')
          .select('id, user_name, department, action, pin_code, scanned_at, location_name, status')
          .eq('status', 'pending')
          .order('created_at', { ascending: false })
          .limit(10)
        if (!error) {
          setAdminPendingList(data || [])
        }
      } else {
        const { data, error } = await supabase.rpc('get_my_pending_pin_verifications')
        if (!error) {
          const row = Array.isArray(data) ? data[0] : data
          setMyPending(row || null)
        }
      }
    } catch {
      // Ignore transient network errors or pre-migration state
    }
  }, [profile, isAdmin])

  useEffect(() => {
    if (!profile || profile.status !== 'approved') return
    fetchPending()

    const timer = setInterval(fetchPending, 3500)
    const handleEventRefresh = () => fetchPending()
    window.addEventListener('pin-verification-updated', handleEventRefresh)

    let channel = null
    if (isAdmin) {
      channel = supabase
        .channel('admin_pin_notifications')
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'pending_pin_verifications' },
          () => fetchPending()
        )
        .subscribe()
    }

    return () => {
      clearInterval(timer)
      window.removeEventListener('pin-verification-updated', handleEventRefresh)
      if (channel) supabase.removeChannel(channel)
    }
  }, [profile, isAdmin, fetchPending])

  const handleAdminDismiss = async (id) => {
    try {
      await supabase
        .from('pending_pin_verifications')
        .update({ status: 'expired' })
        .eq('id', id)
      setAdminPendingList((prev) => prev.filter((item) => item.id !== id))
    } catch (err) {
      console.error('Failed to dismiss PIN request:', err)
    }
  }

  const handleVerifyPin = async (e) => {
    e.preventDefault()
    if (!myPending) return
    const cleaned = pinInput.replace(/\D/g, '').slice(0, 4)
    if (cleaned.length !== 4) {
      setPinError('Please enter the 4-digit PIN from the Admin.')
      return
    }

    setVerifying(true)
    setPinError('')
    try {
      const { data, error } = await supabase.rpc('verify_attendance_pin', {
        p_verification_id: myPending.id,
        p_pin_code: cleaned
      })
      if (error) throw error

      if (data?.success) {
        setPinSuccessMsg(
          `${data.action} verified! Recorded at your exact scan time: ${formatManilaDateTime(myPending.scanned_at)}`
        )
        setMyPending(null)
        setPinInput('')
        window.dispatchEvent(new CustomEvent('attendance-synced', { detail: { syncedCount: 1, remaining: 0 } }))
        setTimeout(() => setPinSuccessMsg(''), 5000)
      } else {
        setPinError(data?.error || 'Incorrect PIN. Please try again.')
      }
    } catch (err) {
      setPinError(err?.message || 'Verification failed. Please try again.')
    } finally {
      setVerifying(false)
    }
  }

  // Admin Floating Notification Banner (Top Right)
  if (isAdmin && adminPendingList.length > 0) {
    return (
      <div className="fixed top-16 right-3 sm:right-6 z-40 w-[calc(100vw-1.5rem)] sm:w-96 space-y-2 animate-fade-in">
        {adminPendingList.map((req) => (
          <div
            key={req.id}
            className="bg-white border-2 border-amber-400 rounded-xl shadow-xl p-3.5 flex items-start justify-between gap-3"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <BellRing className="w-4 h-4 animate-pulse" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-xs font-extrabold text-gray-900 truncate">
                    {req.user_name || 'Staff Member'}
                  </span>
                  <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                    req.action === 'TIME IN'
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-rose-100 text-rose-800'
                  }`}>
                    {req.action}
                  </span>
                </div>
                <p className="text-[11px] text-gray-500 truncate">
                  {req.department || 'Staff'} • Scanned: {formatManilaDateTime(req.scanned_at)}
                </p>
                <div className="mt-1.5 inline-flex items-center gap-2 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1">
                  <span className="text-[10px] font-bold uppercase text-amber-800">4-Digit PIN:</span>
                  <span className="text-base font-black tracking-[0.2em] text-amber-900 font-mono">
                    {req.pin_code}
                  </span>
                </div>
              </div>
            </div>
            <button
              onClick={() => handleAdminDismiss(req.id)}
              className="p-1 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded transition-colors"
              title="Dismiss / Expire"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>
    )
  }

  // Staff: Success toast or Pending PIN Verification Modal
  if (!isAdmin && pinSuccessMsg) {
    return (
      <div className="fixed top-20 left-1/2 -translate-x-1/2 z-50 w-[calc(100vw-2rem)] max-w-md bg-emerald-600 text-white rounded-xl shadow-2xl px-4 py-3 flex items-center gap-3 animate-fade-in">
        <CheckCircle2 className="w-5 h-5 shrink-0" />
        <p className="text-xs sm:text-sm font-semibold">{pinSuccessMsg}</p>
      </div>
    )
  }

  if (!isAdmin && myPending) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm animate-fade-in">
        <div className="w-full max-w-sm bg-white rounded-xl shadow-2xl border border-gray-200 overflow-hidden">
          <div className="bg-gradient-to-r from-amber-500 to-orange-600 px-5 py-4 text-white flex items-center gap-3">
            <div className="p-2 bg-white/20 rounded-lg">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold leading-tight">Enter 4-Digit Scan PIN</h3>
              <p className="text-xs text-amber-100">Ask the Admin for your verification PIN</p>
            </div>
          </div>

          <form onSubmit={handleVerifyPin} className="p-5 space-y-4">
            <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-xs space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-amber-800 font-medium">Action:</span>
                <span className="font-bold text-amber-950">{myPending.action}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-amber-800 font-medium flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" /> Scan Time:
                </span>
                <span className="font-bold text-emerald-700">
                  {formatManilaDateTime(myPending.scanned_at)}
                </span>
              </div>
              <p className="text-[11px] text-amber-700 pt-1">
                Your attendance will be recorded using your exact scan time above.
              </p>
            </div>

            {pinError && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-md flex items-start gap-2 text-xs text-rose-700 font-medium">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{pinError}</span>
              </div>
            )}

            <div>
              <label htmlFor="scan-pin-input" className="block text-xs font-bold text-gray-700 mb-1.5">
                4-Digit Verification PIN
              </label>
              <input
                id="scan-pin-input"
                type="text"
                inputMode="numeric"
                maxLength={4}
                autoFocus
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="• • • •"
                className="w-full text-center text-2xl font-black tracking-[0.5em] font-mono py-3 px-4 border-2 border-gray-300 rounded-lg focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-200"
              />
            </div>

            <button
              type="submit"
              disabled={verifying || pinInput.length !== 4}
              className="w-full py-2.5 px-4 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded-lg font-bold text-sm flex items-center justify-center gap-2 shadow-sm transition-colors"
            >
              <ShieldCheck className="w-4 h-4" />
              {verifying ? 'Verifying...' : 'Verify & Confirm Attendance'}
            </button>
          </form>
        </div>
      </div>
    )
  }

  return null
}
