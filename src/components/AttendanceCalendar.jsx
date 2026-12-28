import { useState, useEffect } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { isRecordLate, getManilaDateKey } from '../utils/scheduleUtils'

function dateKeyFor(year, monthIndex, day) {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

export function AttendanceCalendar({ attendanceRecords, workSchedule, holidays = {}, leaveDays = {}, onSelectDay }) {
  const [currentDate, setCurrentDate] = useState(new Date())
  const [calendarDays, setCalendarDays] = useState([])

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
      days.push({ day: null, status: 'empty' })
    }

    for (let day = 1; day <= totalDays; day++) {
      const dateKey = dateKeyFor(year, month, day)
      const weekday = new Date(year, month, day).getDay()
      const dateStr = new Date(year, month, day).toDateString()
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

      days.push({ day, status, note, date: new Date(year, month, day) })
    }

    setCalendarDays(days)
  }

  const getDayColor = (status) => {
    switch (status) {
      case 'present':
        return 'bg-green-500 text-white hover:bg-green-600'
      case 'late':
        return 'bg-yellow-500 text-white hover:bg-yellow-600'
      case 'incomplete':
        return 'bg-blue-500 text-white hover:bg-blue-600'
      case 'leave':
        return 'bg-teal-500 text-white hover:bg-teal-600'
      case 'holiday':
        return 'bg-indigo-500 text-white hover:bg-indigo-600'
      case 'rest':
        return 'bg-gray-50 text-gray-400 border border-gray-200'
      case 'none':
        return 'bg-gray-200 text-gray-500 hover:bg-gray-300'
      default:
        return 'bg-transparent'
    }
  }

  const getDayLabel = (status) => {
    switch (status) {
      case 'present':
        return 'Present'
      case 'late':
        return 'Late'
      case 'incomplete':
        return 'Incomplete'
      case 'leave':
        return 'On Approved Leave'
      case 'holiday':
        return 'Holiday'
      case 'rest':
        return 'Rest Day (Weekend)'
      case 'none':
        return 'Absent'
      default:
        return ''
    }
  }

  const monthNames = ['January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December']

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
    { status: 'present', label: 'Present' },
    { status: 'late', label: 'Late' },
    { status: 'incomplete', label: 'Incomplete' },
    { status: 'leave', label: 'Leave' },
    { status: 'holiday', label: 'Holiday' },
    { status: 'rest', label: 'Rest Day' },
    { status: 'none', label: 'Absent' }
  ]

  const legendSwatchClass = (status) => {
    switch (status) {
      case 'present':
        return 'bg-green-500'
      case 'late':
        return 'bg-yellow-500'
      case 'incomplete':
        return 'bg-blue-500'
      case 'leave':
        return 'bg-teal-500'
      case 'holiday':
        return 'bg-indigo-500'
      case 'rest':
        return 'bg-gray-50 border border-gray-200'
      default:
        return 'bg-gray-200'
    }
  }

  return (
    <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-4 sm:p-6">
      <div className="flex items-center justify-between mb-4 sm:mb-6">
        <h3 className="text-lg sm:text-xl font-bold text-gray-900 tracking-tight">
          {monthNames[currentDate.getMonth()]} {currentDate.getFullYear()}
        </h3>
        <div className="flex items-center gap-1.5 sm:gap-2">
          <button
            onClick={goToPreviousMonth}
            className="p-1.5 sm:p-2 rounded-md hover:bg-gray-100 transition-colors border border-gray-200"
          >
            <ChevronLeft className="w-4 h-4 sm:w-5 sm:h-5 text-gray-600" />
          </button>
          <button
            onClick={goToToday}
            className="px-2.5 sm:px-3 py-1 text-xs sm:text-sm font-semibold text-primary-600 hover:bg-primary-50 rounded-md border border-primary-200 transition-colors"
          >
            Today
          </button>
          <button
            onClick={goToNextMonth}
            className="p-1.5 sm:p-2 rounded-md hover:bg-gray-100 transition-colors border border-gray-200"
          >
            <ChevronRight className="w-4 h-4 sm:w-5 sm:h-5 text-gray-600" />
          </button>
        </div>
      </div>

      {/* Day headers */}
      <div className="grid grid-cols-7 gap-1 mb-2">
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => (
          <div key={day} className="text-center text-xs sm:text-sm font-bold text-gray-500 py-1.5">
            {day}
          </div>
        ))}
      </div>

      {/* Calendar grid */}
      <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
        {calendarDays.map((day, index) => (
          <div
            key={index}
            role={day.day ? 'button' : undefined}
            tabIndex={day.day ? 0 : undefined}
            onClick={day.day && onSelectDay ? () => onSelectDay(dateKeyFor(currentDate.getFullYear(), currentDate.getMonth(), day.day)) : undefined}
            onKeyDown={day.day && onSelectDay ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                onSelectDay(dateKeyFor(currentDate.getFullYear(), currentDate.getMonth(), day.day))
              }
            } : undefined}
            className={`
              aspect-square flex items-center justify-center rounded-sm sm:rounded-md text-xs sm:text-sm font-semibold
              transition-all duration-150 cursor-pointer relative
              ${getDayColor(day.status)}
              ${day.day ? 'hover:scale-[1.03] hover:shadow-md' : ''}
              ${day.day && onSelectDay ? 'focus:outline-none focus:ring-2 focus:ring-primary-400' : ''}
            `}
            title={day.note
              ? `${getDayLabel(day.status)} — ${day.note}${day.status === 'none' || day.status === 'rest' || day.status === 'holiday' || day.status === 'leave' ? '' : ' (click to open this day in History)'}`
              : day.day && onSelectDay
                ? `${getDayLabel(day.status)} — click to open this day in History`
                : getDayLabel(day.status)}
          >
            {day.day || ''}
            {(day.status === 'holiday' || day.status === 'leave') && (
              <span className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-white/80" />
            )}
          </div>
        ))}
      </div>

      {/* Legend */}
      <div className="flex flex-wrap gap-3 sm:gap-4 mt-5 pt-3 border-t border-gray-200 text-xs text-gray-600">
        {legends.map((legend) => (
          <div key={legend.status} className="flex items-center gap-1.5">
            <div className={`w-3.5 h-3.5 rounded-sm ${legendSwatchClass(legend.status)}`}></div>
            <span className="font-medium">{legend.label}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
