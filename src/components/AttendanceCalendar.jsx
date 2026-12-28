import { useState, useEffect } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { isRecordLate, getManilaDateKey } from '../utils/scheduleUtils'

function dateKeyFor(year, monthIndex, day) {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

export function AttendanceCalendar({ attendanceRecords, workSchedule, holidays = {}, leaveDays = {}, onSelectDay }) {
  const [currentDate, setCurrentDate] = useState(new Date())
  const [calendarDays, setCalendarDays] = useState([])
  const todayKey = getManilaDateKey(new Date())

  useEffect(() => {
    generateCalendarDays()
  }, [currentDate, attendanceRecords, holidays, leaveDays])

  const generateCalendarDays = () => {
    const year = currentDate.getFullYear()
    const month = currentDate.getMonth()

    const firstDay = new Date(year, month, 1)
    const lastDay = new Date(year, month + 1, 0)
    const startDay = firstDay.getDay()
    const totalDays = lastDay.getDate()

    const days = []

    for (let i = 0; i < startDay; i++) {
      days.push({ day: null, status: 'empty', dateKey: null })
    }

    for (let day = 1; day <= totalDays; day++) {
      const dateKey = dateKeyFor(year, month, day)
      const weekday = new Date(year, month, day).getDay()
      const dayRecords = attendanceRecords.filter(record =>
        getManilaDateKey(record.time_in) === dateKey
      )

      const holiday = holidays[dateKey]
      const leave = leaveDays[dateKey]

      let status = 'none'
      let note = null

      if (dayRecords.length > 0) {
        const hasCompleteRecords = dayRecords.every(r => r.time_out)
        const hasLateArrival = dayRecords.some(r => isRecordLate(r, workSchedule))
        if (hasCompleteRecords) {
          status = hasLateArrival ? 'late' : 'present'
        } else {
          status = 'incomplete'
        }
      } else if (leave) {
        status = 'leave'
        note = leave.label
      } else if (holiday) {
        status = 'holiday'
        note = holiday.name
      } else if (weekday === 0 || weekday === 6) {
        status = 'rest'
      }

      days.push({ day, status, note, dateKey, date: new Date(year, month, day) })
    }

    setCalendarDays(days)
  }

  const getDayStyles = (status) => {
    switch (status) {
      case 'present':
        return {
          cell: 'bg-emerald-50 border-emerald-200 text-emerald-900 hover:bg-emerald-100',
          dot: 'bg-emerald-600'
        }
      case 'late':
        return {
          cell: 'bg-amber-50 border-amber-200 text-amber-900 hover:bg-amber-100',
          dot: 'bg-amber-500'
        }
      case 'incomplete':
        return {
          cell: 'bg-sky-50 border-sky-200 text-sky-900 hover:bg-sky-100',
          dot: 'bg-sky-600'
        }
      case 'leave':
        return {
          cell: 'bg-teal-50 border-teal-200 text-teal-900 hover:bg-teal-100',
          dot: 'bg-teal-600'
        }
      case 'holiday':
        return {
          cell: 'bg-indigo-50 border-indigo-200 text-indigo-900 hover:bg-indigo-100',
          dot: 'bg-indigo-600'
        }
      case 'rest':
        return {
          cell: 'bg-slate-50/70 border-slate-100 text-slate-400 hover:bg-slate-100',
          dot: ''
        }
      case 'none':
        return {
          cell: 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50',
          dot: 'bg-slate-300'
        }
      default:
        return { cell: 'bg-transparent border-transparent', dot: '' }
    }
  }

  const getDayLabel = (status) => {
    switch (status) {
      case 'present': return 'Present'
      case 'late': return 'Late'
      case 'incomplete': return 'Incomplete'
      case 'leave': return 'On Approved Leave'
      case 'holiday': return 'Holiday'
      case 'rest': return 'Rest Day (Weekend)'
      case 'none': return 'No Record / Absent'
      default: return ''
    }
  }

  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ]

  const goToPreviousMonth = () => {
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() - 1))
  }

  const goToNextMonth = () => {
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1))
  }

  const goToToday = () => {
    setCurrentDate(new Date())
  }

  const legends = [
    { status: 'present', label: 'Present', swatch: 'bg-emerald-600' },
    { status: 'late', label: 'Late', swatch: 'bg-amber-500' },
    { status: 'incomplete', label: 'Incomplete', swatch: 'bg-sky-600' },
    { status: 'leave', label: 'Leave', swatch: 'bg-teal-600' },
    { status: 'holiday', label: 'Holiday', swatch: 'bg-indigo-600' },
    { status: 'rest', label: 'Rest Day', swatch: 'bg-slate-200 border border-slate-300' },
    { status: 'none', label: 'Absent / No Log', swatch: 'bg-white border border-slate-300' }
  ]

  return (
    <div>
      {/* Month Navigation Bar */}
      <div className="flex items-center justify-between gap-2 mb-4">
        <h3 className="text-base sm:text-lg font-semibold text-slate-900 tracking-tight">
          {monthNames[currentDate.getMonth()]} {currentDate.getFullYear()}
        </h3>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={goToPreviousMonth}
            aria-label="Previous month"
            className="p-1.5 rounded-control border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={goToToday}
            className="px-3 py-1.5 text-xs font-semibold text-primary-700 bg-primary-50 hover:bg-primary-100 rounded-control border border-primary-200 transition-colors"
          >
            Today
          </button>
          <button
            type="button"
            onClick={goToNextMonth}
            aria-label="Next month"
            className="p-1.5 rounded-control border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Weekday Headers */}
      <div className="grid grid-cols-7 gap-1 sm:gap-1.5 mb-1.5">
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => (
          <div
            key={day}
            className="text-center text-[11px] font-semibold uppercase tracking-wider text-slate-500 py-1.5"
          >
            {day}
          </div>
        ))}
      </div>

      {/* Calendar Grid */}
      <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
        {calendarDays.map((day, index) => {
          const isToday = Boolean(day.dateKey && day.dateKey === todayKey)
          const styles = getDayStyles(day.status)
          const isFuture = Boolean(day.dateKey && day.dateKey > todayKey)
          const isInteractive = Boolean(day.day && onSelectDay)

          return (
            <div
              key={index}
              role={isInteractive ? 'button' : undefined}
              tabIndex={isInteractive ? 0 : undefined}
              onClick={isInteractive ? () => onSelectDay(day.dateKey) : undefined}
              onKeyDown={isInteractive ? (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  onSelectDay(day.dateKey)
                }
              } : undefined}
              title={
                day.day
                  ? `${day.dateKey} · ${day.note ? `${getDayLabel(day.status)} — ${day.note}` : getDayLabel(day.status)}${isToday ? ' (Today)' : ''}${onSelectDay ? ' — click to view in History' : ''}`
                  : undefined
              }
              className={`
                min-h-[44px] sm:min-h-[58px] p-1.5 sm:p-2 rounded-control border flex flex-col justify-between
                transition-colors relative
                ${day.day ? styles.cell : 'bg-transparent border-transparent pointer-events-none'}
                ${isToday ? 'ring-2 ring-primary-600 ring-offset-1 border-primary-600 z-10' : ''}
                ${isFuture && day.status === 'none' ? 'opacity-55' : ''}
                ${isInteractive ? 'cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary-500' : ''}
              `}
            >
              {day.day && (
                <>
                  <div className="flex items-center justify-between gap-1">
                    <span className={`text-xs sm:text-sm tabular-nums leading-none ${
                      isToday ? 'font-bold text-primary-700' : 'font-semibold'
                    }`}>
                      {day.day}
                    </span>
                    {isToday && (
                      <span className="hidden sm:inline text-[10px] font-semibold text-primary-700">
                        Today
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1 mt-1">
                    {styles.dot && !isFuture && (
                      <span className={`w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full shrink-0 ${styles.dot}`} />
                    )}
                    <span className="hidden md:inline text-[10px] font-medium truncate opacity-85">
                      {day.status === 'present' ? 'Present'
                        : day.status === 'late' ? 'Late'
                        : day.status === 'incomplete' ? 'Incomplete'
                        : day.status === 'leave' ? 'Leave'
                        : day.status === 'holiday' ? 'Holiday'
                        : day.status === 'rest' ? 'Rest'
                        : ''}
                    </span>
                  </div>
                </>
              )}
            </div>
          )
        })}
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mt-4 pt-3.5 border-t border-slate-200 text-xs text-slate-600">
        {legends.map((legend) => (
          <div key={legend.status} className="inline-flex items-center gap-1.5">
            <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${legend.swatch}`} />
            <span className="font-medium">{legend.label}</span>
          </div>
        ))}
        <div className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm border-2 border-primary-600 shrink-0" />
          <span className="font-medium">Today</span>
        </div>
      </div>
    </div>
  )
}
