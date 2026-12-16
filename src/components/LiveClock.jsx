import { useState, useEffect } from 'react'
import { Clock, Calendar } from 'lucide-react'

export function LiveClock() {
  const [time, setTime] = useState('')
  const [date, setDate] = useState('')

  useEffect(() => {
    const updateTime = () => {
      const now = new Date()
      
      // Format time in HH:MM:SS AM/PM
      const timeString = now.toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true,
        timeZone: 'Asia/Manila'
      })
      
      // Format date
      const dateString = now.toLocaleDateString('en-US', {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        timeZone: 'Asia/Manila'
      })
      
      setTime(timeString)
      setDate(dateString)
    }

    updateTime()
    const interval = setInterval(updateTime, 1000)

    return () => clearInterval(interval)
  }, [])

  return (
    <div className="bg-gradient-to-br from-primary-50 to-primary-100 rounded-md shadow-sm border border-primary-200 px-3.5 py-2 sm:px-4 sm:py-2.5 lg:min-w-[235px]">
      <div className="flex items-center justify-between lg:justify-start gap-2 mb-0.5">
        <span className="inline-flex items-center gap-1.5 text-gray-700 font-semibold text-[11px] sm:text-xs">
          <Calendar className="w-3.5 h-3.5 text-primary-600 flex-shrink-0" />
          {date}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <Clock className="w-4 h-4 sm:w-5 sm:h-5 text-primary-600 flex-shrink-0" />
        <span className="text-lg sm:text-xl lg:text-2xl font-black text-primary-800 tracking-wide leading-tight">{time}</span>
      </div>
      <p className="text-primary-700 font-bold text-[10px] tracking-wide mt-0.5">
        PHILIPPINE STANDARD TIME <span className="font-normal text-primary-600">• Asia/Manila</span>
      </p>
    </div>
  )
}
