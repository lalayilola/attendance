import { useState, useEffect, useRef, useCallback } from 'react'
import { Bot, X, Send, Sparkles, RefreshCw, Database } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import {
  classifyRecordSession,
  computeDayAttendanceStatus,
  isRecordLate,
  normalizeSchedule
} from '../utils/scheduleUtils'

function getManilaDateKey(dateInput = new Date()) {
  return new Date(dateInput).toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' })
}

function getManilaWeekday(dateKey) {
  // Parse YYYY-MM-DD at noon Manila time to avoid DST/midnight edge shifts
  const d = new Date(`${dateKey}T12:00:00+08:00`)
  return d.getDay() // 0 = Sun, 6 = Sat
}

function addDaysToKey(dateKey, deltaDays) {
  const d = new Date(`${dateKey}T12:00:00+08:00`)
  d.setDate(d.getDate() + deltaDays)
  return getManilaDateKey(d)
}

function listWorkingDaysInRange(startKey, endKey) {
  if (!startKey || !endKey || startKey > endKey) return []
  const days = []
  let cur = startKey
  let guard = 0
  while (cur <= endKey && guard < 400) {
    const wd = getManilaWeekday(cur)
    if (wd !== 0 && wd !== 6) {
      days.push(cur)
    }
    cur = addDaysToKey(cur, 1)
    guard++
  }
  return days
}

function getRangeBounds(timeframe, allRecords, todayKey) {
  if (timeframe === 'today') {
    return { startKey: todayKey, endKey: todayKey, label: `Today (${todayKey})` }
  }
  if (timeframe === 'week') {
    const wd = getManilaWeekday(todayKey)
    const diffToMon = wd === 0 ? -6 : 1 - wd
    const startKey = addDaysToKey(todayKey, diffToMon)
    return { startKey, endKey: todayKey, label: `This Week (${startKey} to ${todayKey})` }
  }
  if (timeframe === 'all') {
    let earliest = todayKey
    allRecords.forEach((r) => {
      if (!r.time_in) return
      const k = getManilaDateKey(r.time_in)
      if (k < earliest) earliest = k
    })
    return { startKey: earliest, endKey: todayKey, label: `All Time (${earliest} to ${todayKey})` }
  }
  // Default: current month
  const startKey = `${todayKey.slice(0, 7)}-01`
  return { startKey, endKey: todayKey, label: `This Month (${startKey} to ${todayKey})` }
}

function analyzeAttendance({ staffList, records, timeframe, todayKey }) {
  const { startKey, endKey, label } = getRangeBounds(timeframe, records, todayKey)
  const workingDays = listWorkingDaysInRange(startKey, endKey)
  const workingDaySet = new Set(workingDays)

  const recordsByUser = new Map()
  records.forEach((rec) => {
    const ts = rec.time_in || rec.time_out
    if (!ts) return
    const dateKey = getManilaDateKey(ts)
    if (dateKey < startKey || dateKey > endKey) return
    if (!recordsByUser.has(rec.user_id)) recordsByUser.set(rec.user_id, [])
    recordsByUser.get(rec.user_id).push(rec)
  })

  const stats = staffList.map((staff) => {
    const userRecs = recordsByUser.get(staff.id) || []
    const sched = normalizeSchedule(staff.work_schedule)
    const expectedShifts =
      (sched.morning.enabled ? 1 : 0) +
      (sched.afternoon.enabled ? 1 : 0) +
      (sched.night.enabled ? 1 : 0)
    const dayMap = new Map()

    userRecs.forEach((rec) => {
      const ts = rec.time_in || rec.time_out
      const dateKey = getManilaDateKey(ts)
      if (!dayMap.has(dateKey)) {
        dayMap.set(dateKey, {
          dateKey,
          morningRecord: null,
          afternoonRecord: null,
          nightRecord: null,
          records: []
        })
      }
      const day = dayMap.get(dateKey)
      day.records.push(rec)

      const session = classifyRecordSession(rec, sched)
      if (session === 'MORNING') {
        if (!day.morningRecord || new Date(rec.time_in) < new Date(day.morningRecord.time_in)) {
          day.morningRecord = rec
        }
      } else if (session === 'NIGHT') {
        if (!day.nightRecord || new Date(rec.time_in) < new Date(day.nightRecord.time_in)) {
          day.nightRecord = rec
        }
      } else {
        if (!day.afternoonRecord || new Date(rec.time_in) < new Date(day.afternoonRecord.time_in)) {
          day.afternoonRecord = rec
        }
      }
    })

    let presentWorkingDays = 0
    let totalPresentDays = dayMap.size
    let lateCount = 0
    let totalHours = 0
    const incompleteDates = []
    const partialDates = []
    let presentToday = false
    let inProgressToday = false

    dayMap.forEach((day) => {
      if (workingDaySet.has(day.dateKey)) {
        presentWorkingDays++
      }
      if (day.dateKey === todayKey) {
        presentToday = true
      }

      const { status, statusLabel } = computeDayAttendanceStatus(day, sched)
      if (status === 'incomplete') {
        incompleteDates.push({ dateKey: day.dateKey, statusLabel })
      } else if (status === 'in-progress' && day.dateKey === todayKey) {
        inProgressToday = true
      } else if (status === 'completed' && expectedShifts >= 2 && statusLabel.endsWith('Only')) {
        partialDates.push({ dateKey: day.dateKey, statusLabel })
      }

      day.records.forEach((r) => {
        if (r.time_in && r.time_out) {
          totalHours += Math.max(0, (new Date(r.time_out) - new Date(r.time_in)) / (1000 * 60 * 60))
        }
        if (isRecordLate(r, sched)) {
          lateCount++
        }
      })
    })

    const absentDays = Math.max(0, workingDays.length - presentWorkingDays)

    return {
      id: staff.id,
      name: staff.full_name || staff.email || 'Unknown',
      department: staff.department || 'Unassigned',
      totalPresentDays,
      presentWorkingDays,
      absentDays,
      incompleteCount: incompleteDates.length,
      incompleteDates,
      partialCount: partialDates.length,
      partialDates,
      lateCount,
      totalHours: Number(totalHours.toFixed(1)),
      presentToday,
      inProgressToday
    }
  })

  return {
    rangeLabel: label,
    workingDaysCount: workingDays.length,
    todayIsWeekend: getManilaWeekday(todayKey) === 0 || getManilaWeekday(todayKey) === 6,
    stats
  }
}

function answerQuestion(rawQuery, { staffList, records, defaultTimeframe, isAdmin }) {
  const q = rawQuery.trim().toLowerCase()
  const todayKey = getManilaDateKey()

  // Detect explicit timeframe override in the question
  let tf = defaultTimeframe
  if (q.includes('today')) tf = 'today'
  else if (q.includes('this week') || q.includes('weekly')) tf = 'week'
  else if (q.includes('all time') || q.includes('overall') || q.includes('total')) tf = 'all'
  else if (q.includes('this month') || q.includes('monthly')) tf = 'month'

  const analysis = analyzeAttendance({ staffList, records, timeframe: tf, todayKey })
  const { stats, rangeLabel, workingDaysCount, todayIsWeekend } = analysis

  if (stats.length === 0) {
    return 'No approved staff records were found in the database yet.'
  }

  // 1. Check if asking about a specific staff member by name
  if (isAdmin) {
    const matchedStaff = stats.find((s) => {
      const lowerName = s.name.toLowerCase()
      if (lowerName.length >= 3 && q.includes(lowerName)) return true
      const tokens = lowerName.split(/\s+/).filter((t) => t.length >= 3)
      return tokens.some((tok) => new RegExp(`\\b${tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(q))
    })

    if (matchedStaff && !q.includes('who ')) {
      const incText = matchedStaff.incompleteCount > 0
        ? `\n• Incomplete scans: ${matchedStaff.incompleteCount} (${matchedStaff.incompleteDates.map((d) => `${d.dateKey}: ${d.statusLabel}`).join(', ')})`
        : '\n• Incomplete scans: 0'
      return (
        `📊 ${matchedStaff.name} (${matchedStaff.department})\n` +
        `Range: ${rangeLabel} (${workingDaysCount} working day${workingDaysCount === 1 ? '' : 's'})\n` +
        `• Present: ${matchedStaff.totalPresentDays} day(s)\n` +
        `• Absent: ${matchedStaff.absentDays} working day(s)\n` +
        `• Late arrivals: ${matchedStaff.lateCount}\n` +
        `• Total hours: ${matchedStaff.totalHours} hrs` +
        incText
      )
    }
  }

  // 2. Absent today
  if (q.includes('absent') && q.includes('today')) {
    const absentToday = stats.filter((s) => !s.presentToday)
    const presentToday = stats.filter((s) => s.presentToday)
    const weekendNote = todayIsWeekend ? ' (Note: today is a weekend)' : ''
    if (absentToday.length === 0) {
      return `✅ Everyone (${presentToday.length}/${stats.length} staff) has timed in today (${todayKey})${weekendNote}.`
    }
    const preview = absentToday.slice(0, 10).map((s, i) => `${i + 1}. ${s.name} (${s.department})`).join('\n')
    const more = absentToday.length > 10 ? `\n...and ${absentToday.length - 10} more.` : ''
    return `📋 Absent Today (${todayKey})${weekendNote}: ${absentToday.length} of ${stats.length} staff\n${preview}${more}`
  }

  // 3. Many / Most Absents
  if (/(absent|absences|missing|no show|wala)/.test(q)) {
    const ranked = [...stats].sort((a, b) => b.absentDays - a.absentDays || a.totalPresentDays - b.totalPresentDays)
    if (!isAdmin) {
      const me = ranked[0]
      return `📊 Your Attendance (${rangeLabel}):\n• Absent: ${me.absentDays} out of ${workingDaysCount} working day(s)\n• Present: ${me.totalPresentDays} day(s)\n• Late: ${me.lateCount}`
    }
    const top = ranked.slice(0, 5)
    const lines = top.map((s, idx) =>
      `${idx + 1}. ${s.name} — ${s.absentDays} absent (${s.totalPresentDays} present / ${workingDaysCount} workdays)`
    )
    return `📉 Most Absences — ${rangeLabel}:\n${lines.join('\n')}`
  }

  // 4. More / Most Presents
  if (/(present|top attendance|best attendance|most active|highest attendance|always)/.test(q)) {
    const ranked = [...stats].sort((a, b) => b.totalPresentDays - a.totalPresentDays || b.totalHours - a.totalHours)
    if (!isAdmin) {
      const me = ranked[0]
      return `📊 Your Attendance (${rangeLabel}):\n• Present: ${me.totalPresentDays} day(s)\n• Absent: ${me.absentDays} working day(s)\n• Total hours: ${me.totalHours} hrs`
    }
    const top = ranked.slice(0, 5)
    const lines = top.map((s, idx) =>
      `${idx + 1}. ${s.name} — ${s.totalPresentDays} present, ${s.absentDays} absent (${s.totalHours} hrs)`
    )
    return `🏆 Most Presents — ${rangeLabel}:\n${lines.join('\n')}`
  }

  // 5. Incomplete / Single Time-In/Out
  if (/(incomplete|time in only|no out|forgot|single|one time|unclosed)/.test(q)) {
    const withInc = stats.filter((s) => s.incompleteCount > 0).sort((a, b) => b.incompleteCount - a.incompleteCount)
    const withPartial = stats.filter((s) => s.partialCount > 0).sort((a, b) => b.partialCount - a.partialCount)
    const activeToday = stats.filter((s) => s.inProgressToday)
    const activeNote = activeToday.length > 0
      ? `\n\n🕒 Active today (In Progress, awaiting Time Out): ${activeToday.map((s) => s.name).join(', ')}`
      : ''
    const partialNote = withPartial.length > 0
      ? `\n\n📌 Partial Shift Days (missed another shift): ${withPartial.slice(0, 5).map((s) => `${s.name} (${s.partialDates.slice(0, 3).map((d) => `${d.dateKey}: ${d.statusLabel}`).join(', ')})`).join('; ')}`
      : ''
    if (withInc.length === 0 && withPartial.length === 0) {
      return `✅ No incomplete or partial-shift attendance records found for ${rangeLabel}.${activeNote}`
    }
    const incSection = withInc.length > 0
      ? `⚠️ Incomplete / Single-Scan Records — ${rangeLabel}:\n` +
        withInc.slice(0, 6).map((s, idx) =>
          `${idx + 1}. ${s.name} — ${s.incompleteCount} day(s): ${s.incompleteDates.slice(0, 3).map((d) => `${d.dateKey} (${d.statusLabel})`).join(', ')}`
        ).join('\n')
      : `✅ No missing Time-In/Time-Out scans for ${rangeLabel}.`
    return `${incSection}${partialNote}${activeNote}`
  }

  // 6. Late / Tardiness
  if (/(late|tardy|tardiness)/.test(q)) {
    const ranked = [...stats].filter((s) => s.lateCount > 0).sort((a, b) => b.lateCount - a.lateCount)
    if (ranked.length === 0) {
      return `✅ No late arrivals recorded for ${rangeLabel}.`
    }
    const lines = ranked.slice(0, 5).map((s, idx) =>
      `${idx + 1}. ${s.name} — ${s.lateCount} late arrival(s)`
    )
    return `⏰ Most Late Arrivals — ${rangeLabel}:\n${lines.join('\n')}`
  }

  // 7. Total Hours
  if (/(hour|hours|worked)/.test(q)) {
    const ranked = [...stats].sort((a, b) => b.totalHours - a.totalHours)
    const lines = ranked.slice(0, 5).map((s, idx) =>
      `${idx + 1}. ${s.name} — ${s.totalHours} hrs (${s.totalPresentDays} day(s))`
    )
    return `⏱️ Top Hours Worked — ${rangeLabel}:\n${lines.join('\n')}`
  }

  // Default Summary
  if (!isAdmin) {
    const me = stats[0]
    return (
      `📊 Your Summary (${rangeLabel}):\n` +
      `• Present: ${me.totalPresentDays} day(s)\n` +
      `• Absent: ${me.absentDays} working day(s)\n` +
      `• Incomplete scans: ${me.incompleteCount}\n` +
      `• Late arrivals: ${me.lateCount}\n` +
      `• Total hours: ${me.totalHours} hrs`
    )
  }

  const mostAbsent = [...stats].sort((a, b) => b.absentDays - a.absentDays)[0]
  const mostPresent = [...stats].sort((a, b) => b.totalPresentDays - a.totalPresentDays)[0]
  const presentTodayCount = stats.filter((s) => s.presentToday).length

  return (
    `📊 Attendance Overview — ${rangeLabel} (${workingDaysCount} working day${workingDaysCount === 1 ? '' : 's'}):\n` +
    `• Approved Staff: ${stats.length} (${presentTodayCount} scanned today)\n` +
    `• Most Presents: ${mostPresent.name} (${mostPresent.totalPresentDays} day(s))\n` +
    `• Most Absents: ${mostAbsent.name} (${mostAbsent.absentDays} absent)\n\n` +
    `Try asking: "Who has many absents?", "Who has more presents?", "Who is absent today?", or "Who has incomplete scans?"`
  )
}

export function AIAssistant({ bottomOffsetClass = 'bottom-5' }) {
  const { profile } = useAuth()
  const isAdmin = profile?.role === 'admin'

  const [isOpen, setIsOpen] = useState(false)
  const [timeframe, setTimeframe] = useState('month')
  const [loadingData, setLoadingData] = useState(false)
  const [fetchError, setFetchError] = useState('')
  const [staffList, setStaffList] = useState([])
  const [records, setRecords] = useState([])
  const [lastSyncedAt, setLastSyncedAt] = useState(null)
  const [input, setInput] = useState('')
  const [messages, setMessages] = useState([
    {
      id: 'welcome',
      sender: 'bot',
      text: isAdmin
        ? 'Hi! I can check live attendance data from the database. Ask me who has many absents, more presents, incomplete scans, or a specific staff member.'
        : 'Hi! Ask me about your live attendance stats (presents, absents, late arrivals, or incomplete scans).'
    }
  ])

  const scrollRef = useRef(null)

  const loadLiveAttendance = useCallback(async () => {
    if (!profile) return { fetchedStaff: [], fetchedRecords: [] }
    setLoadingData(true)
    setFetchError('')
    try {
      if (isAdmin) {
        const [{ data: profilesData, error: profErr }, { data: recData, error: recErr }] = await Promise.all([
          supabase
            .from('profiles')
            .select('*')
            .order('full_name', { ascending: true }),
          supabase
            .from('attendance_records')
            .select('*')
            .order('time_in', { ascending: false })
            .limit(5000)
        ])
        if (profErr) throw profErr
        if (recErr) throw recErr

        const approvedStaff = (profilesData || []).filter(
          (p) => p.role !== 'admin' && p.status === 'approved'
        )
        const allRecs = recData || []
        setStaffList(approvedStaff)
        setRecords(allRecs)
        setLastSyncedAt(new Date())
        return { fetchedStaff: approvedStaff, fetchedRecords: allRecs }
      } else {
        const { data: recData, error: recErr } = await supabase
          .from('attendance_records')
          .select('*')
          .eq('user_id', profile.id)
          .order('time_in', { ascending: false })
          .limit(2000)
        if (recErr) throw recErr

        const selfList = [profile]
        const myRecs = recData || []
        setStaffList(selfList)
        setRecords(myRecs)
        setLastSyncedAt(new Date())
        return { fetchedStaff: selfList, fetchedRecords: myRecs }
      }
    } catch (err) {
      console.error('AI Assistant fetch error:', err)
      setFetchError(err?.message || 'Failed to load database')
      return { fetchedStaff: [], fetchedRecords: [] }
    } finally {
      setLoadingData(false)
    }
  }, [profile, isAdmin])

  useEffect(() => {
    if (isOpen && !lastSyncedAt) {
      loadLiveAttendance()
    }
  }, [isOpen, lastSyncedAt, loadLiveAttendance])

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [messages, isOpen])

  const sendQuestion = async (questionText) => {
    const trimmed = questionText.trim()
    if (!trimmed) return

    const userMsg = { id: `u_${Date.now()}`, sender: 'user', text: trimmed }
    setMessages((prev) => [...prev, userMsg])
    setInput('')

    let activeStaff = staffList
    let activeRecords = records
    const isStale = !lastSyncedAt || (Date.now() - lastSyncedAt.getTime() > 15000)
    if (isStale || activeStaff.length === 0) {
      const { fetchedStaff, fetchedRecords } = await loadLiveAttendance()
      activeStaff = fetchedStaff
      activeRecords = fetchedRecords
    }

    const reply = answerQuestion(trimmed, {
      staffList: activeStaff,
      records: activeRecords,
      defaultTimeframe: timeframe,
      isAdmin
    })

    setMessages((prev) => [
      ...prev,
      { id: `b_${Date.now()}`, sender: 'bot', text: reply }
    ])
  }

  const quickPrompts = isAdmin
    ? [
        'Who has many absents?',
        'Who has more presents?',
        'Who is absent today?',
        'Who has incomplete scans?'
      ]
    : [
        'How many absents do I have?',
        'How many presents do I have?',
        'Do I have incomplete scans?',
        'My summary'
      ]

  useEffect(() => {
    if (!isOpen) return
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setIsOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isOpen])

  return (
    <>
      {/* Floating AI Chat Window */}
      {isOpen && (
        <div
          role="dialog"
          aria-label="Attendance AI Assistant"
          className={`fixed right-4 ${bottomOffsetClass === 'bottom-20' ? 'bottom-36' : 'bottom-20'} sm:right-6 z-50 w-[calc(100vw-2rem)] sm:w-96 bg-white rounded-panel border border-slate-200 shadow-modal flex flex-col overflow-hidden animate-fade-in`}
          style={{ maxHeight: 'min(540px, calc(100vh - 7rem))' }}
        >
          {/* Header */}
          <div className="bg-primary-700 text-white px-4 py-3 flex items-center justify-between border-b border-primary-800">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-white/15 flex items-center justify-center flex-shrink-0">
                <Bot className="w-4 h-4 text-white" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-bold leading-tight truncate">Attendance AI</h3>
                <p className="text-[10px] text-primary-100 flex items-center gap-1">
                  <Database className="w-2.5 h-2.5" />
                  {loadingData
                    ? 'Syncing live data...'
                    : fetchError
                      ? 'DB error (tap refresh)'
                      : `Live DB (${staffList.length} staff, ${records.length} logs)`}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={loadLiveAttendance}
                disabled={loadingData}
                className="p-1.5 rounded-md hover:bg-white/15 transition-colors disabled:opacity-50"
                title="Refresh live data"
                aria-label="Refresh live attendance data"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="p-1.5 rounded-md hover:bg-white/15 transition-colors"
                title="Close AI Assistant"
                aria-label="Close AI Assistant"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Timeframe Selector */}
          <div className="px-3 py-2 bg-gray-50 border-b border-gray-200 flex items-center gap-1.5 overflow-x-auto">
            {[
              { id: 'today', label: 'Today' },
              { id: 'week', label: 'This Week' },
              { id: 'month', label: 'This Month' },
              { id: 'all', label: 'All Time' }
            ].map((tf) => (
              <button
                key={tf.id}
                onClick={() => setTimeframe(tf.id)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap transition-colors ${
                  timeframe === tf.id
                    ? 'bg-primary-600 text-white shadow-sm'
                    : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-100'
                }`}
              >
                {tf.label}
              </button>
            ))}
          </div>

          {/* Messages */}
          <div ref={scrollRef} className="flex-1 overflow-y-auto p-3 space-y-2.5 bg-gray-50/50">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex ${m.sender === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[88%] rounded-xl px-3 py-2 text-xs whitespace-pre-line leading-relaxed shadow-sm ${
                    m.sender === 'user'
                      ? 'bg-primary-600 text-white rounded-br-sm'
                      : 'bg-white text-gray-800 border border-gray-200 rounded-bl-sm'
                  }`}
                >
                  {m.text}
                </div>
              </div>
            ))}
          </div>

          {/* Quick Chips */}
          <div className="px-3 pt-2 pb-1 bg-white border-t border-gray-100 flex flex-wrap gap-1.5">
            {quickPrompts.map((q) => (
              <button
                key={q}
                onClick={() => sendQuestion(q)}
                className="text-[11px] px-2 py-1 rounded-full bg-primary-50 hover:bg-primary-100 text-primary-700 font-medium border border-primary-200 transition-colors"
              >
                {q}
              </button>
            ))}
          </div>

          {/* Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault()
              sendQuestion(input)
            }}
            className="p-2.5 bg-white border-t border-gray-200 flex items-center gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about absents, presents, staff..."
              className="flex-1 text-xs px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
            />
            <button
              type="submit"
              disabled={!input.trim()}
              className="p-2 rounded-control bg-primary-600 hover:bg-primary-700 text-white disabled:opacity-40 transition-colors"
              title="Send"
              aria-label="Send question"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      )}

      {/* Floating Lower-Right Trigger Icon */}
      <button
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        aria-label={isOpen ? 'Close Attendance AI Assistant' : 'Open Attendance AI Assistant'}
        aria-expanded={isOpen}
        title="Attendance AI Assistant"
        className={`fixed right-4 ${bottomOffsetClass} sm:right-6 z-50 w-12 h-12 rounded-full bg-primary-700 hover:bg-primary-800 text-white shadow-popover flex items-center justify-center transition-colors ring-2 ring-white ${!isOpen ? 'animate-ai-bounce' : ''}`}
      >
        {isOpen ? (
          <X className="w-5 h-5" />
        ) : (
          <div className="relative">
            <Bot className="w-5 h-5" />
            <Sparkles className="w-3 h-3 text-amber-300 absolute -top-1.5 -right-1.5" />
          </div>
        )}
      </button>
    </>
  )
}
