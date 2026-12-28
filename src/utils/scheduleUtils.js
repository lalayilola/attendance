export const DEFAULT_WORK_SCHEDULE = {
  preset: 'regular',
  morning: { enabled: true, start: '08:00', end: '12:00' },
  afternoon: { enabled: true, start: '13:00', end: '17:00' },
  night: { enabled: false, start: '21:00', end: '05:00' },
  regular_days_label: '8:00AM-12:00PM; 1:00-5:00PM',
  saturdays_label: ''
}

export const SCHEDULE_PRESETS = {
  regular: {
    key: 'regular',
    name: 'Regular (Morning & Afternoon)',
    description: 'Standard 8:00 AM – 12:00 PM & 1:00 PM – 5:00 PM',
    schedule: {
      preset: 'regular',
      morning: { enabled: true, start: '08:00', end: '12:00' },
      afternoon: { enabled: true, start: '13:00', end: '17:00' },
      night: { enabled: false, start: '21:00', end: '05:00' },
      regular_days_label: '8:00AM-12:00PM; 1:00-5:00PM',
      saturdays_label: ''
    }
  },
  afternoon_night: {
    key: 'afternoon_night',
    name: 'Afternoon & Night',
    description: 'No morning shift • Afternoon & Night schedule',
    schedule: {
      preset: 'afternoon_night',
      morning: { enabled: false, start: '08:00', end: '12:00' },
      afternoon: { enabled: true, start: '13:00', end: '17:00' },
      night: { enabled: true, start: '18:00', end: '22:00' },
      regular_days_label: '1:00-5:00PM; 6:00-10:00PM',
      saturdays_label: ''
    }
  },
  night_only: {
    key: 'night_only',
    name: 'Night Shift Only',
    description: 'Night duty only (e.g. 9:00 PM – 5:00 AM)',
    schedule: {
      preset: 'night_only',
      morning: { enabled: false, start: '08:00', end: '12:00' },
      afternoon: { enabled: false, start: '13:00', end: '17:00' },
      night: { enabled: true, start: '21:00', end: '05:00' },
      regular_days_label: '9:00PM-5:00AM',
      saturdays_label: ''
    }
  },
  morning_only: {
    key: 'morning_only',
    name: 'Morning Only',
    description: 'Morning duty only (8:00 AM – 12:00 PM)',
    schedule: {
      preset: 'morning_only',
      morning: { enabled: true, start: '08:00', end: '12:00' },
      afternoon: { enabled: false, start: '13:00', end: '17:00' },
      night: { enabled: false, start: '21:00', end: '05:00' },
      regular_days_label: '8:00AM-12:00PM',
      saturdays_label: ''
    }
  }
}

export function normalizeSchedule(raw) {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_WORK_SCHEDULE,
      morning: { ...DEFAULT_WORK_SCHEDULE.morning },
      afternoon: { ...DEFAULT_WORK_SCHEDULE.afternoon },
      night: { ...DEFAULT_WORK_SCHEDULE.night }
    }
  }

  return {
    preset: raw.preset || 'custom',
    morning: {
      enabled: raw.morning?.enabled ?? true,
      start: raw.morning?.start || '08:00',
      end: raw.morning?.end || '12:00'
    },
    afternoon: {
      enabled: raw.afternoon?.enabled ?? true,
      start: raw.afternoon?.start || '13:00',
      end: raw.afternoon?.end || '17:00'
    },
    night: {
      enabled: raw.night?.enabled ?? false,
      start: raw.night?.start || '21:00',
      end: raw.night?.end || '05:00'
    },
    regular_days_label: raw.regular_days_label || '',
    saturdays_label: raw.saturdays_label || ''
  }
}

export function formatTime12Short(hhmm) {
  if (!hhmm || !hhmm.includes(':')) return hhmm || ''
  const [hStr, mStr] = hhmm.split(':')
  let h = parseInt(hStr, 10)
  const m = mStr.padStart(2, '0')
  const suffix = h >= 12 ? 'PM' : 'AM'
  if (h === 0) h = 12
  else if (h > 12) h -= 12
  return `${h}:${m}${suffix}`
}

export function buildOfficialHoursLabel(rawSchedule) {
  const s = normalizeSchedule(rawSchedule)
  if (s.regular_days_label && s.regular_days_label.trim()) {
    return s.regular_days_label.trim()
  }
  const parts = []
  if (s.morning.enabled) parts.push(`${formatTime12Short(s.morning.start)}-${formatTime12Short(s.morning.end)}`)
  if (s.afternoon.enabled) parts.push(`${formatTime12Short(s.afternoon.start)}-${formatTime12Short(s.afternoon.end)}`)
  if (s.night.enabled) parts.push(`${formatTime12Short(s.night.start)}-${formatTime12Short(s.night.end)}`)
  return parts.join('; ') || '8:00AM-12:00PM; 1:00-5:00PM'
}

export function getScheduleBadgeText(rawSchedule) {
  const s = normalizeSchedule(rawSchedule)
  const active = []
  if (s.morning.enabled) active.push('Morning')
  if (s.afternoon.enabled) active.push('Afternoon')
  if (s.night.enabled) active.push('Night')
  return active.length > 0 ? active.join(' + ') : 'Regular'
}

export function parseHHMMToMinutes(hhmm, fallbackMins = 0) {
  if (!hhmm || !hhmm.includes(':')) return fallbackMins
  const [h, m] = hhmm.split(':').map(n => parseInt(n, 10))
  if (Number.isNaN(h) || Number.isNaN(m)) return fallbackMins
  return h * 60 + m
}

export function getManilaHourMinute(dateInput) {
  const d = new Date(dateInput)
  const str = d.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Manila'
  })
  const [h, m] = str.split(':').map(n => parseInt(n, 10))
  return { hour: h, minute: m, totalMinutes: h * 60 + m }
}

export function getManilaDateKey(dateInput) {
  return new Date(dateInput).toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' })
}

/**
 * Classifies a record into 'MORNING' | 'AFTERNOON' | 'NIGHT' using record.session_type
 * when available, or the employee's work_schedule as a smart fallback.
 */
export function classifyRecordSession(record, rawSchedule) {
  if (record?.session_type) {
    const upper = String(record.session_type).toUpperCase()
    if (upper === 'MORNING' || upper === 'AFTERNOON' || upper === 'NIGHT') {
      return upper
    }
  }

  const s = normalizeSchedule(rawSchedule)
  const { totalMinutes } = getManilaHourMinute(record.time_in)

  if (!s.morning.enabled && !s.afternoon.enabled && s.night.enabled) {
    return 'NIGHT'
  }

  const pmEnd = parseHHMMToMinutes(s.afternoon.end, 17 * 60)
  const ntStart = parseHHMMToMinutes(s.night.start, 18 * 60)
  const cutoff = ntStart <= pmEnd ? pmEnd + 15 : Math.max(pmEnd, ntStart - 45)

  if (!s.morning.enabled && s.afternoon.enabled && s.night.enabled) {
    return totalMinutes < cutoff ? 'AFTERNOON' : 'NIGHT'
  }

  if (s.morning.enabled && !s.afternoon.enabled && s.night.enabled) {
    const splitMins = Math.max(14 * 60, ntStart - 60)
    return totalMinutes < splitMins ? 'MORNING' : 'NIGHT'
  }

  if (totalMinutes < 12 * 60) return 'MORNING'
  if (s.night.enabled && totalMinutes >= cutoff) return 'NIGHT'
  return 'AFTERNOON'
}

/**
 * Returns the 2 primary session columns used in UI tables and DTR Form 48
 * according to the staff member's schedule.
 */
export function getScheduleSlots(rawSchedule) {
  const s = normalizeSchedule(rawSchedule)

  // Night only
  if (!s.morning.enabled && !s.afternoon.enabled && s.night.enabled) {
    return {
      slot1: { key: 'NIGHT', label: 'NIGHT', shortLabel: 'Night Shift' },
      slot2: { key: null, label: 'AFTERNOON', shortLabel: '—' }
    }
  }

  // Afternoon + Night (no morning)
  if (!s.morning.enabled && s.afternoon.enabled && s.night.enabled) {
    return {
      slot1: { key: 'AFTERNOON', label: 'AFTERNOON', shortLabel: 'Afternoon' },
      slot2: { key: 'NIGHT', label: 'NIGHT', shortLabel: 'Night' }
    }
  }

  // Morning + Night
  if (s.morning.enabled && !s.afternoon.enabled && s.night.enabled) {
    return {
      slot1: { key: 'MORNING', label: 'MORNING', shortLabel: 'Morning' },
      slot2: { key: 'NIGHT', label: 'NIGHT', shortLabel: 'Night' }
    }
  }

  // Afternoon Only
  if (!s.morning.enabled && s.afternoon.enabled && !s.night.enabled) {
    return {
      slot1: { key: 'MORNING', label: 'MORNING', shortLabel: 'Morning' },
      slot2: { key: 'AFTERNOON', label: 'AFTERNOON', shortLabel: 'Afternoon' }
    }
  }

  // Default: Regular (Morning + Afternoon)
  return {
    slot1: { key: 'MORNING', label: 'MORNING', shortLabel: 'Morning (AM)' },
    slot2: { key: 'AFTERNOON', label: 'AFTERNOON', shortLabel: 'Afternoon (PM)' }
  }
}

/**
 * Computes late arrival minutes against the employee's first enabled shift start time.
 */
export function isRecordLate(record, rawSchedule) {
  if (!record?.time_in) return false
  const s = normalizeSchedule(rawSchedule)
  const session = classifyRecordSession(record, s)
  const key = session.toLowerCase()
  const shift = s[key]
  if (!shift || !shift.enabled) return false

  const schedStart = parseHHMMToMinutes(shift.start, 8 * 60)
  const { totalMinutes } = getManilaHourMinute(record.time_in)

  // Grace period of 15 minutes
  if (key === 'night' && schedStart >= 18 * 60 && totalMinutes < 6 * 60) {
    // Arrived past midnight for a night shift -> definitely late
    return true
  }
  return totalMinutes > schedStart + 15
}

const SHIFT_SESSION_SLOTS = [
  { key: 'morning', slot: 'morningRecord', label: 'Morning', endFallback: 12 * 60 },
  { key: 'afternoon', slot: 'afternoonRecord', label: 'Afternoon', endFallback: 17 * 60 },
  { key: 'night', slot: 'nightRecord', label: 'Night', endFallback: 5 * 60 }
]

/**
 * Single source of truth for a day's attendance shortfall.
 *
 * Undertime = scheduled shift minutes minus minutes actually worked:
 *   - late starts and early departures both reduce worked minutes,
 *   - an enabled shift with no scan that day contributes its full span,
 *   - lunch breaks are never counted (shift windows exclude 12:00-1:00 PM),
 *   - excused days (holiday/approved leave) and today's in-progress day
 *     contribute nothing,
 *   - open sessions without a Time Out contribute nothing measurable
 *     (the Incomplete/In Progress badge covers them).
 *
 * Also returns tardiness minutes and unscanned shift labels for badges.
 */
export function computeDayShortfall(day, rawSchedule, { excused = false } = {}) {
  const s = normalizeSchedule(rawSchedule)
  const todayKey = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' })
  const isToday = day?.dateKey === todayKey

  let undertimeMinutes = 0
  let expectedMinutes = 0
  let workedMinutes = 0
  let lateMinutes = 0
  const missingSessions = []

  SHIFT_SESSION_SLOTS.forEach(({ key, slot, label, endFallback }) => {
    const shift = s[key]
    if (!shift?.enabled) return

    const schedStart = parseHHMMToMinutes(shift.start, key === 'morning' ? 8 * 60 : key === 'afternoon' ? 13 * 60 : 21 * 60)
    let schedEnd = parseHHMMToMinutes(shift.end, endFallback)
    if (schedEnd <= schedStart) schedEnd += 24 * 60 // overnight (night) shift
    const shiftLen = schedEnd - schedStart
    expectedMinutes += shiftLen

    const rec = day?.[slot]
    if (!rec || !rec.time_in) {
      // Whole shift never scanned: full shortfall unless excused or still today
      if (!excused && !isToday) {
        undertimeMinutes += shiftLen
        missingSessions.push(label)
      }
      return
    }

    let inMins = getManilaHourMinute(rec.time_in).totalMinutes
    if (schedEnd > 24 * 60 && inMins < schedStart - 180) {
      inMins += 24 * 60
    }
    lateMinutes += Math.min(shiftLen, Math.max(0, inMins - schedStart))

    if (rec.time_out) {
      const worked = (new Date(rec.time_out) - new Date(rec.time_in)) / 60000
      const workedClamped = Math.max(0, worked)
      workedMinutes += workedClamped
      undertimeMinutes += Math.max(0, shiftLen - workedClamped)
    }
  })

  return {
    totalMinutes: Math.round(undertimeMinutes),
    hours: Math.floor(undertimeMinutes / 60),
    minutes: Math.round(undertimeMinutes) % 60,
    expectedMinutes,
    workedMinutes: Math.round(workedMinutes),
    lateMinutes: Math.round(lateMinutes),
    missingSessions
  }
}

/**
 * Backwards-compatible wrapper: computes undertime from a sessions map keyed
 * by MORNING / AFTERNOON / NIGHT. Semantics now match computeDayShortfall
 * (shortfall vs schedule, including unscanned enabled shifts).
 */
export function computeDayUndertimeMinutes(sessionsMap, rawSchedule) {
  return computeDayShortfall({
    dateKey: undefined,
    morningRecord: sessionsMap?.MORNING ?? null,
    afternoonRecord: sessionsMap?.AFTERNOON ?? null,
    nightRecord: sessionsMap?.NIGHT ?? null
  }, rawSchedule)
}

/**
 * Computes day-level attendance status and badge label.
 * Distinguishes live "In Progress" scans today from past-day single/incomplete scans
 * (e.g., "Time In Only", "Time Out Only", "Incomplete (No Out)").
 * Also reports late arrivals and undertime for filtering and badges.
 */
export function computeDayAttendanceStatus(day, rawSchedule) {
  const s = normalizeSchedule(rawSchedule)
  const todayKey = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' })
  const sessionRecs = [day.morningRecord, day.afternoonRecord, day.nightRecord].filter(Boolean)

  const hasMissingOut = sessionRecs.some((r) => r.time_in && !r.time_out)
  const hasMissingIn = sessionRecs.some((r) => !r.time_in && r.time_out)
  const hasAnyCompleted = sessionRecs.some((r) => r.time_in && r.time_out)
  const hasLateArrival = sessionRecs.some((r) => isRecordLate(r, rawSchedule))

  if (hasMissingOut || hasMissingIn) {
    if (day.dateKey === todayKey) {
      if (hasMissingIn && !hasAnyCompleted) {
        return { status: 'incomplete', statusLabel: 'Time Out Only', late: hasLateArrival }
      }
      return { status: 'in-progress', statusLabel: 'In Progress', late: hasLateArrival }
    }

    if (hasMissingOut && !hasAnyCompleted) {
      return { status: 'incomplete', statusLabel: 'Time In Only', late: hasLateArrival }
    }
    if (hasMissingIn && !hasAnyCompleted) {
      return { status: 'incomplete', statusLabel: 'Time Out Only', late: hasLateArrival }
    }
    return { status: 'incomplete', statusLabel: 'Incomplete (No Out)', late: hasLateArrival }
  }

  const done = []
  if (day.morningRecord?.time_out) done.push('AM')
  if (day.afternoonRecord?.time_out) done.push('PM')
  if (day.nightRecord?.time_out) done.push('Night')

  const expectedShifts =
    (s.morning.enabled ? 1 : 0) +
    (s.afternoon.enabled ? 1 : 0) +
    (s.night.enabled ? 1 : 0)

  let statusLabel = 'Completed'
  if (done.length >= expectedShifts && expectedShifts >= 2) {
    statusLabel = 'Full Day'
  } else if (done.length >= 2) {
    statusLabel = `${done.join(' + ')} Done`
  } else if (done.length === 1) {
    statusLabel = `${done[0]} Only`
  }

  return { status: 'completed', statusLabel, late: hasLateArrival }
}
