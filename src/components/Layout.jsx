import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { 
  LayoutDashboard, 
  QrCode, 
  History, 
  User, 
  LogOut, 
  Clock, 
  CheckCircle, 
  Users, 
  Hourglass,
  Shield,
  WifiOff,
  RefreshCw,
  CloudUpload,
  CalendarClock,
  Bell,
  CheckCheck
} from 'lucide-react'
import { useState, useEffect } from 'react'
import { supabase } from '../lib/supabase'
import { classifyRecordSession, normalizeSchedule } from '../utils/scheduleUtils'
import { getOfflineQueue, refreshStaffCache, syncOfflineQueue } from '../utils/offlineSync'
import {
  fetchNotifications,
  fetchUnreadNotificationCount,
  markAllNotificationsRead,
  markNotificationRead,
  notificationTimeLabel
} from '../utils/notifications'
import { AIAssistant } from './AIAssistant'
import { PinChallengePanel } from './PinChallengePanel'

export function Layout({ children }) {
  const { profile, signOut } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [todayStatus, setTodayStatus] = useState({ 
    morningIn: false, 
    morningOut: false,
    afternoonIn: false,
    afternoonOut: false,
    nightIn: false,
    nightOut: false
  })
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true)
  const [queuedCount, setQueuedCount] = useState(() => getOfflineQueue().length)
  const [syncing, setSyncing] = useState(false)
  const [syncNotice, setSyncNotice] = useState('')
  const [notifications, setNotifications] = useState([])
  const [unreadNotifs, setUnreadNotifs] = useState(0)
  const [notifPanelOpen, setNotifPanelOpen] = useState(false)
  const [notifLoading, setNotifLoading] = useState(false)
  const [navViewMode, setNavViewMode] = useState(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'mobile' : 'website'
  )

  // Navigation layout follows the device automatically:
  // small screens get the bottom bar, larger screens get the sidebar.
  useEffect(() => {
    if (typeof window === 'undefined') return
    localStorage.removeItem('malimono_nav_mode')
    const mq = window.matchMedia('(max-width: 767px)')
    const onChange = (e) => setNavViewMode(e.matches ? 'mobile' : 'website')
    setNavViewMode(mq.matches ? 'mobile' : 'website')
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  useEffect(() => {
    if (profile && profile.role !== 'admin') {
      fetchTodayStatus()
    }
    if (profile && (typeof navigator === 'undefined' || navigator.onLine)) {
      refreshStaffCache()
      syncOfflineQueue()
    }
  }, [profile])

  useEffect(() => {
    const handleOnline = async () => {
      setIsOnline(true)
      refreshStaffCache()
      setSyncing(true)
      await syncOfflineQueue()
      setSyncing(false)
    }
    const handleOffline = () => setIsOnline(false)
    const handleQueueUpdate = (e) => {
      setQueuedCount(e?.detail?.count ?? getOfflineQueue().length)
    }
    const handleSynced = (e) => {
      const n = e?.detail?.syncedCount || 0
      setQueuedCount(e?.detail?.remaining ?? getOfflineQueue().length)
      if (n > 0) {
        setSyncNotice(`Synced ${n} offline scan${n > 1 ? 's' : ''} to database!`)
        if (profile && profile.role !== 'admin') fetchTodayStatus()
        setTimeout(() => setSyncNotice(''), 5000)
      }
    }

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    window.addEventListener('offline-queue-updated', handleQueueUpdate)
    window.addEventListener('attendance-synced', handleSynced)

    const retryTimer = setInterval(() => {
      if (navigator.onLine && getOfflineQueue().length > 0) {
        syncOfflineQueue()
      }
    }, 15000)

    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
      window.removeEventListener('offline-queue-updated', handleQueueUpdate)
      window.removeEventListener('attendance-synced', handleSynced)
      clearInterval(retryTimer)
    }
  }, [profile])

  const handleManualSync = async () => {
    if (!navigator.onLine || syncing) return
    setSyncing(true)
    await syncOfflineQueue()
    setSyncing(false)
  }

  // -----------------------------------------
  // Notifications feed (bell in the header)
  // -----------------------------------------
  const loadNotifications = async ({ withList = true } = {}) => {
    try {
      const unread = await fetchUnreadNotificationCount()
      setUnreadNotifs(unread)
      if (withList) {
        setNotifLoading(true)
        const list = await fetchNotifications()
        setNotifications(list)
      }
    } catch (err) {
      console.warn('Notification refresh skipped:', err?.message || err)
    } finally {
      setNotifLoading(false)
    }
  }

  useEffect(() => {
    if (!profile) return
    loadNotifications({ withList: true })
    const interval = setInterval(() => loadNotifications({ withList: false }), 30000)
    const onFocus = () => loadNotifications({ withList: false })
    window.addEventListener('focus', onFocus)
    return () => {
      clearInterval(interval)
      window.removeEventListener('focus', onFocus)
    }
  }, [profile])

  const toggleNotifPanel = async () => {
    const nextOpen = !notifPanelOpen
    setNotifPanelOpen(nextOpen)
    if (nextOpen) await loadNotifications({ withList: true })
  }

  const handleMarkAllRead = async () => {
    setUnreadNotifs(0)
    setNotifications(prev => prev.map(n => ({ ...n, read_at: n.read_at || new Date().toISOString() })))
    const { error } = await markAllNotificationsRead()
    if (error) console.warn('Mark-all-read failed:', error.message)
  }

  const handleNotifClick = async (notif) => {
    if (!notif.read_at) {
      setNotifications(prev => prev.map(n => n.id === notif.id ? { ...n, read_at: new Date().toISOString() } : n))
      setUnreadNotifs(prev => Math.max(0, prev - 1))
      await markNotificationRead(notif.id)
    }
    setNotifPanelOpen(false)
    if (notif.link) navigate(notif.link)
  }

  const fetchTodayStatus = async () => {
    try {
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' })
      const sched = normalizeSchedule(profile?.work_schedule)
      const { data } = await supabase
        .from('attendance_records')
        .select('*')
        .eq('user_id', profile.id)
        .gte('time_in', `${today}T00:00:00+08:00`)
        .order('time_in', { ascending: true })

      if (data && data.length > 0) {
        let mIn = false, mOut = false, aIn = false, aOut = false, nIn = false, nOut = false
        data.forEach(r => {
          const session = classifyRecordSession(r, sched)
          if (session === 'MORNING') {
            mIn = true
            if (r.time_out) mOut = true
          } else if (session === 'NIGHT') {
            nIn = true
            if (r.time_out) nOut = true
          } else {
            aIn = true
            if (r.time_out) aOut = true
          }
        })

        setTodayStatus({
          morningIn: mIn,
          morningOut: mOut,
          afternoonIn: aIn,
          afternoonOut: aOut,
          nightIn: nIn,
          nightOut: nOut
        })
      }
    } catch (error) {
      console.error('Error fetching today status:', error)
    }
  }

  const handleSignOut = async () => {
    await signOut()
    navigate('/login')
  }

  const navItems = profile?.role === 'admin'
    ? [
        { path: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
        { path: '/history', icon: History, label: 'Staff Logs' },
        { path: '/admin', icon: Users, label: 'Staff' },
        { path: '/admin-operations', icon: CalendarClock, label: 'Operations' },
        { path: '/profile', icon: User, label: 'Profile' },
      ]
    : [
        { path: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
        { path: '/my-qr', icon: QrCode, label: 'My QR' },
        { path: '/history', icon: History, label: 'History' },
        { path: '/profile', icon: User, label: 'Profile' },
      ]

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      {/* Top Header Bar across all devices */}
      <header className="sticky top-0 z-30 bg-white border-b border-gray-200 shadow-sm">
        <div className={`${navViewMode === 'website' ? 'w-full px-3 sm:px-4 py-2.5' : 'max-w-6xl mx-auto px-4 sm:px-6 py-3'} flex items-center justify-between gap-4`}>
          {/* Logo / Municipality Branding */}
          <Link to="/dashboard" className="flex items-center gap-3 group">
            <img
              src="/Municipality of Malimono Seal.png"
              alt="Municipality of Malimono Seal"
              className="w-10 h-10 sm:w-11 sm:h-11 object-contain drop-shadow-sm transition-transform group-hover:scale-105"
            />
            <div>
              <h1 className="text-base sm:text-lg font-black text-gray-900 leading-tight tracking-tight group-hover:text-primary-700 transition-colors">
                Municipality of Malimono
              </h1>
              <p className="text-[11px] sm:text-xs font-semibold text-primary-700">
                Attendance Monitoring System
              </p>
            </div>
          </Link>

          {/* User Quick Info & Sign Out */}
          <div className="flex items-center gap-2 sm:gap-4">
            {/* Notifications bell + dropdown */}
            <div className="relative">
              <button
                onClick={toggleNotifPanel}
                className="relative p-2 rounded-md border border-gray-200 bg-gray-50 hover:bg-gray-100 text-gray-700 transition-colors shadow-sm"
                title="Notifications"
                aria-label="Notifications"
              >
                <Bell size={16} className={unreadNotifs > 0 ? 'text-primary-600' : 'text-gray-600'} />
                {unreadNotifs > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[9px] font-extrabold flex items-center justify-center shadow">
                    {unreadNotifs > 99 ? '99+' : unreadNotifs}
                  </span>
                )}
              </button>

              {notifPanelOpen && (
                <>
                  <div
                    className="fixed inset-0 z-30"
                    onClick={() => setNotifPanelOpen(false)}
                  />
                  <div className="absolute right-0 top-full mt-2 w-[320px] max-w-[calc(100vw-1.5rem)] bg-white rounded-xl shadow-2xl border border-gray-200 z-40 overflow-hidden animate-fade-in">
                    <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 bg-gray-50">
                      <p className="text-xs font-extrabold text-gray-800 uppercase tracking-wider">
                        Notifications
                      </p>
                      {unreadNotifs > 0 && (
                        <button
                          onClick={handleMarkAllRead}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold text-primary-700 bg-primary-50 border border-primary-200 hover:bg-primary-100 transition-colors"
                          title="Mark all as read"
                        >
                          <CheckCheck size={11} /> Mark all read
                        </button>
                      )}
                    </div>

                    <div className="max-h-80 overflow-y-auto divide-y divide-gray-100">
                      {notifLoading && notifications.length === 0 ? (
                        <div className="p-4 space-y-2">
                          {[...Array(3)].map((_, i) => (
                            <div key={i} className="h-10 bg-gray-100 rounded-md animate-pulse" />
                          ))}
                        </div>
                      ) : notifications.length === 0 ? (
                        <div className="p-6 text-center text-xs text-gray-500">
                          <Bell size={20} className="mx-auto mb-2 text-gray-300" />
                          No notifications yet.
                        </div>
                      ) : notifications.map((notif) => (
                        <button
                          key={notif.id}
                          onClick={() => handleNotifClick(notif)}
                          className={`w-full text-left px-4 py-3 hover:bg-gray-50 transition-colors ${
                            notif.read_at ? '' : 'bg-primary-50/60'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className={`text-xs leading-snug ${notif.read_at ? 'font-semibold text-gray-800' : 'font-extrabold text-gray-900'}`}>
                              {notif.title}
                            </p>
                            <span className="text-[9px] font-semibold text-gray-400 whitespace-nowrap shrink-0">
                              {notificationTimeLabel(notif.created_at)}
                            </span>
                          </div>
                          {notif.message && (
                            <p className="text-[11px] text-gray-600 leading-relaxed mt-1">{notif.message}</p>
                          )}
                          {!notif.read_at && (
                            <span className="inline-block w-1.5 h-1.5 rounded-full bg-primary-600 mt-1.5" />
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Today's status mini chips / Admin Badge */}
            {profile?.role === 'admin' ? (
              <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-purple-50 border border-purple-200 text-purple-700 text-xs font-bold shadow-sm">
                <Shield size={13} className="text-purple-600" /> Administrator
              </span>
            ) : (
              <div className="hidden sm:flex items-center gap-1.5 text-xs">
                {normalizeSchedule(profile?.work_schedule).morning.enabled && (
                <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border font-semibold ${
                  todayStatus.morningIn && todayStatus.morningOut
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : todayStatus.morningIn
                      ? 'bg-amber-50 border-amber-200 text-amber-800'
                      : 'bg-gray-100 border-gray-200 text-gray-500'
                }`}>
                  AM: {todayStatus.morningIn ? (todayStatus.morningOut ? 'Done' : 'Timed In') : 'Pending'}
                </span>
                )}
                {normalizeSchedule(profile?.work_schedule).afternoon.enabled && (
                <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border font-semibold ${
                  todayStatus.afternoonIn && todayStatus.afternoonOut
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : todayStatus.afternoonIn
                      ? 'bg-amber-50 border-amber-200 text-amber-800'
                      : 'bg-gray-100 border-gray-200 text-gray-500'
                }`}>
                  PM: {todayStatus.afternoonIn ? (todayStatus.afternoonOut ? 'Done' : 'Timed In') : 'Pending'}
                </span>
                )}
                {normalizeSchedule(profile?.work_schedule).night.enabled && (
                <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border font-semibold ${
                  todayStatus.nightIn && todayStatus.nightOut
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : todayStatus.nightIn
                      ? 'bg-indigo-50 border-indigo-200 text-indigo-800'
                      : 'bg-gray-100 border-gray-200 text-gray-500'
                }`}>
                  Night: {todayStatus.nightIn ? (todayStatus.nightOut ? 'Done' : 'Timed In') : 'Pending'}
                </span>
                )}
              </div>
            )}

            {/* Website / Mobile navigation switches automatically by device width */}

            {/* Sign Out Button (mobile header only; sidebar footer holds it on website) */}
            {navViewMode === 'mobile' && (
              <button
                onClick={handleSignOut}
                className="p-2 sm:px-3 sm:py-1.5 text-rose-600 hover:bg-rose-50 rounded-md border border-rose-200 hover:border-rose-300 font-bold text-xs flex items-center gap-1.5 transition-colors shadow-sm"
                title="Sign Out"
              >
                <LogOut size={15} />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Offline Mode / Auto-Sync Status Banner */}
      {(!isOnline || queuedCount > 0 || syncNotice) && (
        <div className={`border-b px-4 py-2 text-xs font-semibold ${
          syncNotice && isOnline && queuedCount === 0
            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
            : !isOnline
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : 'bg-blue-50 border-blue-200 text-blue-900'
        }`}>
          <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {!isOnline ? (
                <WifiOff className="w-4 h-4 text-amber-600 flex-shrink-0" />
              ) : syncing ? (
                <RefreshCw className="w-4 h-4 text-blue-600 animate-spin flex-shrink-0" />
              ) : (
                <CloudUpload className="w-4 h-4 text-emerald-600 flex-shrink-0" />
              )}
              <span>
                {syncNotice && isOnline && queuedCount === 0
                  ? syncNotice
                  : !isOnline
                    ? `Offline Mode — scans will be saved locally${queuedCount > 0 ? ` (${queuedCount} queued)` : ''} and synced automatically when Wi-Fi returns.`
                    : `${queuedCount} offline scan${queuedCount > 1 ? 's' : ''} ready to sync to database.`}
              </span>
            </div>
            {isOnline && queuedCount > 0 && (
              <button
                onClick={handleManualSync}
                disabled={syncing}
                className="inline-flex items-center gap-1 px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded text-[11px] font-bold transition-colors disabled:opacity-50"
              >
                <RefreshCw className={`w-3 h-3 ${syncing ? 'animate-spin' : ''}`} />
                {syncing ? 'Syncing...' : 'Sync Now'}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Body Wrapper: Sidebar in Website Mode, Full-Width in Mobile Mode */}
      <div className="flex-1 flex w-full">
        {navViewMode === 'website' && (
          <aside
            aria-label="Sidebar Navigation"
            className="w-16 sm:w-56 shrink-0 bg-white border-r border-gray-200 flex flex-col justify-between py-4 px-2 sm:px-3"
          >
            <div className="space-y-1.5 sticky top-20">
              <p className="hidden sm:block px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-gray-400">
                Navigation
              </p>
              {navItems.map((item) => {
                const Icon = item.icon
                const isActive = location.pathname === item.path
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    title={item.label}
                    className={`flex items-center justify-center sm:justify-start gap-3 px-2 sm:px-3 py-2.5 rounded-lg text-sm transition-all duration-150 ${
                      isActive
                        ? 'bg-primary-50 text-primary-700 font-bold border border-primary-200 shadow-sm'
                        : 'text-gray-600 hover:text-gray-900 hover:bg-gray-100 font-medium border border-transparent'
                    }`}
                  >
                    <Icon size={18} className={isActive ? 'text-primary-600 shrink-0' : 'shrink-0'} />
                    <span className="hidden sm:inline truncate">{item.label}</span>
                  </Link>
                )
              })}
            </div>

            {/* Sidebar footer: profile shortcut + sign out (website mode) */}
            <div className="sticky bottom-0 mt-auto bg-white pt-3 border-t border-gray-200 space-y-1.5 pb-1">
              <Link
                to="/profile"
                title="View Profile"
                className="flex items-center justify-center sm:justify-start gap-2.5 px-2 sm:px-3 py-2 rounded-lg text-sm font-medium text-gray-600 hover:text-gray-900 hover:bg-gray-100 border border-transparent transition-all"
              >
                <div className="w-8 h-8 rounded-md bg-primary-100 flex items-center justify-center text-primary-700 font-bold overflow-hidden border border-primary-200 shrink-0">
                  {profile?.profile_picture ? (
                    <img src={profile.profile_picture} alt="Profile" className="w-full h-full object-cover" />
                  ) : (
                    profile?.full_name ? profile.full_name[0].toUpperCase() : 'U'
                  )}
                </div>
                <div className="hidden sm:block text-left min-w-0">
                  <p className="text-xs font-bold text-gray-900 leading-tight truncate max-w-[110px]">
                    {profile?.full_name?.split(' ')[0] || 'Profile'}
                  </p>
                  <span className="text-[10px] font-semibold text-gray-500 uppercase">
                    {profile?.role}
                  </span>
                </div>
              </Link>

              <button
                onClick={handleSignOut}
                title="Sign Out"
                className="w-full flex items-center justify-center sm:justify-start gap-2 px-2 sm:px-3 py-2 rounded-lg text-rose-600 hover:bg-rose-50 border border-transparent hover:border-rose-200 font-bold text-sm transition-colors"
              >
                <LogOut size={18} className="shrink-0" />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            </div>
          </aside>
        )}

        {/* Main Content Area */}
        <main className={`flex-1 min-w-0 max-w-6xl w-full mx-auto p-3.5 sm:p-6 lg:p-8 ${navViewMode === 'mobile' ? 'pb-28 sm:pb-28' : 'pb-10'}`}>
          {profile?.status === 'pending' && location.pathname !== '/profile' ? (
            <div className="flex flex-col items-center justify-center py-20 px-4 text-center bg-white rounded-lg border border-gray-200 shadow-sm">
              <div className="w-16 h-16 bg-amber-100 rounded-lg flex items-center justify-center mb-5">
                <Hourglass className="w-8 h-8 text-amber-600" />
              </div>
              <h2 className="text-xl font-bold text-gray-900 mb-2">Account Pending Approval</h2>
              <p className="text-gray-600 text-sm max-w-md">
                Your account has been registered and is awaiting approval from an administrator.
                You'll be able to access attendance features once approved.
              </p>
              <p className="text-xs text-gray-500 mt-4">
                You can still view and update your <Link to="/profile" className="text-primary-600 font-bold hover:underline">profile</Link>.
              </p>
            </div>
          ) : (
            children
          )}
        </main>
      </div>

      {/* Persistent Bottom Navigation Bar (Mobile Mode) */}
      {navViewMode === 'mobile' && (
        <nav 
          aria-label="Bottom Navigation" 
          className="fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-gray-200 shadow-[0_-4px_16px_rgba(0,0,0,0.06)]"
        >
          <div className="max-w-2xl mx-auto px-2 sm:px-6">
            <div className="flex items-center justify-around py-1.5 sm:py-2">
              {navItems.map((item) => {
                const Icon = item.icon
                const isActive = location.pathname === item.path
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    className={`
                      flex-1 flex flex-col items-center justify-center py-1 sm:py-1.5 px-2 rounded-md transition-all duration-150 relative group
                      ${isActive 
                        ? 'text-primary-600 font-bold bg-primary-50/70' 
                        : 'text-gray-500 hover:text-gray-900 hover:bg-gray-100/70 font-medium'
                      }
                    `}
                  >
                    {/* Active Indicator Top Line */}
                    {isActive && (
                      <span className="absolute -top-1.5 sm:-top-2 w-8 h-1 bg-primary-600 rounded-sm"></span>
                    )}

                    <Icon 
                      size={20} 
                      className={`transition-transform duration-150 ${isActive ? 'scale-110 text-primary-600' : 'group-hover:scale-105'}`} 
                    />
                    <span className="text-[11px] sm:text-xs tracking-tight mt-0.5">
                      {item.label}
                    </span>
                  </Link>
                )
              })}
            </div>
          </div>
        </nav>
      )}

      {/* Floating AI Attendance Assistant (Lower Right) */}
      {profile && profile.status !== 'pending' && (
        <AIAssistant bottomOffsetClass={navViewMode === 'mobile' ? 'bottom-20' : 'bottom-5'} />
      )}

      {/* Admin Live PIN Notifications & Staff 4-Digit PIN Challenge Modal */}
      {profile && profile.status === 'approved' && <PinChallengePanel />}
    </div>
  )
}
