import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { 
  LayoutDashboard, 
  QrCode, 
  History, 
  User, 
  LogOut, 
  Users, 
  Hourglass,
  Shield,
  WifiOff,
  RefreshCw,
  CloudUpload,
  CalendarClock,
  Bell,
  CheckCheck,
  Building2,
  PanelLeftClose,
  PanelLeftOpen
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
import { StatusBadge, Button } from './ui'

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
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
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

  useEffect(() => {
    if (!notifPanelOpen) return
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setNotifPanelOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [notifPanelOpen])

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
        { path: '/admin-departments', icon: Building2, label: 'Departments' },
        { path: '/profile', icon: User, label: 'Profile' },
      ]
    : [
        { path: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
        { path: '/my-qr', icon: QrCode, label: 'My QR' },
        { path: '/history', icon: History, label: 'History' },
        { path: '/profile', icon: User, label: 'Profile' },
      ]

  const workSchedule = normalizeSchedule(profile?.work_schedule)

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col overflow-x-clip">
      {/* Subtle Civic Accent Rule */}
      <div className="h-[3px] w-full bg-primary-700 shrink-0" />

      {/* Global Top Header Bar */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 shadow-panel">
        <div className={`${navViewMode === 'website' ? 'w-full px-3 sm:px-5' : 'max-w-6xl mx-auto px-4 sm:px-6'} h-16 flex items-center justify-between gap-4`}>
          {/* Left: Sidebar toggle (desktop) + Municipal Seal & Title */}
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            {navViewMode === 'website' && (
              <button
                type="button"
                onClick={() => setSidebarCollapsed((prev) => !prev)}
                className="hidden sm:inline-flex p-2 rounded-control border border-transparent text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors shrink-0"
                title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                aria-expanded={!sidebarCollapsed}
              >
                {sidebarCollapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
              </button>
            )}

            <Link to="/dashboard" className="flex items-center gap-2.5 sm:gap-3 group min-w-0">
              <img
                src="/Municipality of Malimono Seal.png"
                alt="Municipality of Malimono Seal"
                className="w-9 h-9 sm:w-10 sm:h-10 object-contain shrink-0"
              />
              <div className="min-w-0">
                <h1 className="text-sm sm:text-base font-bold text-slate-900 leading-tight tracking-tight truncate group-hover:text-primary-700 transition-colors">
                  Municipality of Malimono
                </h1>
                <p className="text-[11px] font-semibold text-primary-700 leading-tight truncate">
                  Attendance Monitoring System
                </p>
              </div>
            </Link>
          </div>

          {/* Right: Attendance Status Indicators, Notifications & Mobile Sign Out */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {/* Today's shift status indicators / Admin Role Badge */}
            {profile?.role === 'admin' ? (
              <StatusBadge status="primary" icon={Shield} className="hidden sm:inline-flex px-2.5 py-1">
                Administrator
              </StatusBadge>
            ) : (
              <div className="hidden sm:flex items-center gap-1.5">
                {workSchedule.morning.enabled && (
                  <StatusBadge
                    status={
                      todayStatus.morningIn && todayStatus.morningOut
                        ? 'completed'
                        : todayStatus.morningIn
                          ? 'warning'
                          : 'neutral'
                    }
                  >
                    AM: {todayStatus.morningIn ? (todayStatus.morningOut ? 'Done' : 'Timed In') : 'Pending'}
                  </StatusBadge>
                )}
                {workSchedule.afternoon.enabled && (
                  <StatusBadge
                    status={
                      todayStatus.afternoonIn && todayStatus.afternoonOut
                        ? 'completed'
                        : todayStatus.afternoonIn
                          ? 'warning'
                          : 'neutral'
                    }
                  >
                    PM: {todayStatus.afternoonIn ? (todayStatus.afternoonOut ? 'Done' : 'Timed In') : 'Pending'}
                  </StatusBadge>
                )}
                {workSchedule.night.enabled && (
                  <StatusBadge
                    status={
                      todayStatus.nightIn && todayStatus.nightOut
                        ? 'completed'
                        : todayStatus.nightIn
                          ? 'night'
                          : 'neutral'
                    }
                  >
                    Night: {todayStatus.nightIn ? (todayStatus.nightOut ? 'Done' : 'Timed In') : 'Pending'}
                  </StatusBadge>
                )}
              </div>
            )}

            {/* Notifications Bell + Popover */}
            <div className="relative">
              <button
                type="button"
                onClick={toggleNotifPanel}
                className="relative p-2 rounded-control border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 hover:text-slate-900 transition-colors"
                title="Notifications"
                aria-label="Notifications"
                aria-haspopup="true"
                aria-expanded={notifPanelOpen}
              >
                <Bell size={16} className={unreadNotifs > 0 ? 'text-primary-600' : 'text-slate-600'} />
                {unreadNotifs > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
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
                  <div className="absolute right-0 top-full mt-2 w-[336px] max-w-[calc(100vw-1.5rem)] bg-white rounded-panel shadow-popover border border-slate-200 z-40 overflow-hidden animate-fade-in">
                    <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 bg-slate-50">
                      <p className="text-xs font-semibold text-slate-800 uppercase tracking-wider">
                        Notifications
                      </p>
                      {unreadNotifs > 0 && (
                        <button
                          type="button"
                          onClick={handleMarkAllRead}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-control text-[11px] font-semibold text-primary-700 bg-primary-50 border border-primary-200 hover:bg-primary-100 transition-colors"
                          title="Mark all as read"
                        >
                          <CheckCheck size={12} /> Mark all read
                        </button>
                      )}
                    </div>

                    <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                      {notifLoading && notifications.length === 0 ? (
                        <div className="p-4 space-y-2.5">
                          {[...Array(3)].map((_, i) => (
                            <div key={i} className="h-10 bg-slate-100 rounded-control animate-pulse" />
                          ))}
                        </div>
                      ) : notifications.length === 0 ? (
                        <div className="p-8 text-center text-xs text-slate-500">
                          <Bell size={20} className="mx-auto mb-2 text-slate-300" />
                          No notifications yet.
                        </div>
                      ) : notifications.map((notif) => (
                        <button
                          type="button"
                          key={notif.id}
                          onClick={() => handleNotifClick(notif)}
                          className={`w-full text-left px-4 py-3 hover:bg-slate-50 transition-colors ${
                            notif.read_at ? '' : 'bg-primary-50/50'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className={`text-xs leading-snug ${notif.read_at ? 'font-medium text-slate-800' : 'font-semibold text-slate-900'}`}>
                              {notif.title}
                            </p>
                            <span className="text-[11px] text-slate-400 whitespace-nowrap shrink-0 tabular-nums">
                              {notificationTimeLabel(notif.created_at)}
                            </span>
                          </div>
                          {notif.message && (
                            <p className="text-xs text-slate-600 leading-relaxed mt-1">{notif.message}</p>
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

            {/* Sign Out Button (mobile header only; sidebar footer holds it on desktop) */}
            {navViewMode === 'mobile' && (
              <Button
                variant="danger-outline"
                size="sm"
                onClick={handleSignOut}
                title="Sign Out"
                className="px-2 sm:px-3"
              >
                <LogOut size={15} />
                <span className="hidden sm:inline">Sign Out</span>
              </Button>
            )}
          </div>
        </div>
      </header>

      {/* Offline Mode / Auto-Sync Status Banner */}
      {(!isOnline || queuedCount > 0 || syncNotice) && (
        <div className={`border-b px-4 py-2 text-xs font-medium ${
          syncNotice && isOnline && queuedCount === 0
            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
            : !isOnline
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : 'bg-primary-50 border-primary-200 text-primary-900'
        }`}>
          <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {!isOnline ? (
                <WifiOff className="w-4 h-4 text-amber-600 shrink-0" />
              ) : syncing ? (
                <RefreshCw className="w-4 h-4 text-primary-600 animate-spin shrink-0" />
              ) : (
                <CloudUpload className="w-4 h-4 text-emerald-600 shrink-0" />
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
              <Button
                variant="primary"
                size="sm"
                onClick={handleManualSync}
                disabled={syncing}
                className="py-1 px-2.5 text-[11px]"
              >
                <RefreshCw className={`w-3 h-3 ${syncing ? 'animate-spin' : ''}`} />
                {syncing ? 'Syncing...' : 'Sync Now'}
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Body Wrapper: Sidebar on Website/Desktop, Full-Width on Mobile */}
      <div className="flex-1 flex w-full">
        {navViewMode === 'website' && (
          <aside
            aria-label="Sidebar Navigation"
            className={`${
              sidebarCollapsed ? 'w-16 px-2' : 'w-16 sm:w-56 px-2 sm:px-3'
            } shrink-0 bg-white border-r border-slate-200 flex flex-col justify-between py-4 transition-[width] duration-200 ease-out`}
          >
            <div className="space-y-1 sticky top-20">
              {!sidebarCollapsed && (
                <p className="hidden sm:block px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Navigation
                </p>
              )}
              {navItems.map((item) => {
                const Icon = item.icon
                const isActive = location.pathname === item.path
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    title={item.label}
                    aria-current={isActive ? 'page' : undefined}
                    className={`relative flex items-center ${
                      sidebarCollapsed ? 'justify-center px-2' : 'justify-center sm:justify-start px-2 sm:px-3'
                    } gap-2.5 py-2.5 rounded-control text-sm transition-colors ${
                      isActive
                        ? 'bg-primary-50 text-primary-800 font-semibold'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 font-medium'
                    }`}
                  >
                    {isActive && (
                      <span
                        aria-hidden="true"
                        className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-primary-700"
                      />
                    )}
                    <Icon size={18} className={`shrink-0 ${isActive ? 'text-primary-700' : 'text-slate-500'}`} />
                    {!sidebarCollapsed && (
                      <span className="hidden sm:inline truncate">{item.label}</span>
                    )}
                  </Link>
                )
              })}
            </div>

            {/* Sidebar Footer: User Profile Shortcut + Sign Out */}
            <div className="sticky bottom-0 mt-auto bg-white pt-3 border-t border-slate-200 space-y-1.5 pb-1">
              <Link
                to="/profile"
                title="View Profile"
                className={`flex items-center ${
                  sidebarCollapsed ? 'justify-center px-1.5' : 'justify-center sm:justify-start px-2 sm:px-2.5'
                } gap-2.5 py-2 rounded-control text-sm hover:bg-slate-100 transition-colors`}
              >
                <div className="w-8 h-8 rounded-control bg-primary-50 flex items-center justify-center text-primary-700 font-bold text-xs overflow-hidden border border-primary-200 shrink-0">
                  {profile?.profile_picture ? (
                    <img src={profile.profile_picture} alt="Profile" className="w-full h-full object-cover" />
                  ) : (
                    profile?.full_name ? profile.full_name[0].toUpperCase() : 'U'
                  )}
                </div>
                {!sidebarCollapsed && (
                  <div className="hidden sm:block text-left min-w-0">
                    <p className="text-xs font-semibold text-slate-900 leading-tight truncate max-w-[125px]">
                      {profile?.full_name || 'Profile'}
                    </p>
                    <p className="text-[11px] font-medium text-slate-500 capitalize">
                      {profile?.role === 'admin' ? 'Administrator' : 'Employee'}
                    </p>
                  </div>
                )}
              </Link>

              <button
                type="button"
                onClick={handleSignOut}
                title="Sign Out"
                className={`w-full flex items-center ${
                  sidebarCollapsed ? 'justify-center px-2' : 'justify-center sm:justify-start px-2 sm:px-3'
                } gap-2.5 py-2 rounded-control text-rose-700 hover:bg-rose-50 font-semibold text-xs sm:text-sm transition-colors`}
              >
                <LogOut size={17} className="shrink-0" />
                {!sidebarCollapsed && <span className="hidden sm:inline">Sign Out</span>}
              </button>
            </div>
          </aside>
        )}

        {/* Main Content Area (expands smoothly when sidebar collapses) */}
        <main className={`flex-1 min-w-0 w-full mx-auto p-4 sm:p-6 transition-[max-width] duration-200 ease-out ${
          navViewMode === 'website'
            ? (sidebarCollapsed ? 'max-w-[1440px] pb-10' : 'max-w-7xl pb-10')
            : 'max-w-6xl pb-24'
        }`}>
          {profile?.status === 'pending' && location.pathname !== '/profile' ? (
            <div className="ui-card flex flex-col items-center justify-center py-16 px-4 text-center">
              <div className="w-12 h-12 bg-amber-50 border border-amber-200 rounded-panel flex items-center justify-center mb-4">
                <Hourglass className="w-6 h-6 text-amber-600" />
              </div>
              <h2 className="text-lg font-bold text-slate-900 mb-1.5">Account Pending Approval</h2>
              <p className="text-slate-600 text-sm max-w-md leading-relaxed">
                Your account has been registered and is awaiting approval from an administrator.
                You will be able to access attendance features once approved.
              </p>
              <p className="text-xs text-slate-500 mt-4">
                You can still view and update your{' '}
                <Link to="/profile" className="text-primary-700 font-semibold hover:underline">
                  profile
                </Link>.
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
          className="fixed bottom-0 inset-x-0 z-40 bg-white border-t border-slate-200 shadow-[0_-2px_10px_rgba(15,23,42,0.05)]"
        >
          <div className="max-w-2xl mx-auto px-2">
            <div className="flex items-center justify-around py-1.5">
              {navItems.map((item) => {
                const Icon = item.icon
                const isActive = location.pathname === item.path
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    aria-current={isActive ? 'page' : undefined}
                    className={`flex-1 min-h-[44px] flex flex-col items-center justify-center py-1.5 px-1.5 rounded-control transition-colors relative ${
                      isActive
                        ? 'text-primary-700 font-semibold'
                        : 'text-slate-500 hover:text-slate-900 font-medium'
                    }`}
                  >
                    {isActive && (
                      <span
                        aria-hidden="true"
                        className="absolute -top-1.5 w-8 h-[3px] bg-primary-700 rounded-b"
                      />
                    )}
                    <Icon size={19} className={isActive ? 'text-primary-700' : 'text-slate-500'} />
                    <span className="text-[11px] leading-tight mt-0.5 truncate max-w-full">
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
    </div>
  )
}
