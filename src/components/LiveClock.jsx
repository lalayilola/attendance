import { useState, useEffect } from 'react'
import { Clock, Calendar } from 'lucide-react'

export function LiveClock() {
  const [time, setTime] = useState('')
  const [date, setDate] = useState('')

  useEffect(() => {
    const updateTime = () => {
      const now = new Date()

      const timeString = now.toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true,
        timeZone: 'Asia/Manila'
      })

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
    <div className="bg-slate-50 border border-slate-200 rounded-control px-3.5 py-2.5 sm:px-4 sm:min-w-[240px] shrink-0">
      <div className="flex items-center gap-1.5 text-slate-600 text-xs font-medium">
        <Calendar className="w-3.5 h-3.5 text-primary-600 shrink-0" />
        <span className="truncate">{date}</span>
      </div>
      <div className="flex items-center gap-2 mt-1">
        <Clock className="w-4 h-4 text-primary-700 shrink-0" />
        <span className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight tabular-nums leading-none">
          {time}
        </span>
      </div>
      <p className="text-[11px] font-medium text-slate-500 mt-1">
        Philippine Standard Time · Asia/Manila
      </p>
    </div>
  )
}
