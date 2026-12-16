import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import {
  normalizeSchedule,
  buildOfficialHoursLabel,
  classifyRecordSession,
  getScheduleSlots,
  computeDayUndertimeMinutes,
  getManilaDateKey
} from './scheduleUtils'

function formatDTRTime(dateString) {
  if (!dateString) return ''
  const d = new Date(dateString)
  // CSC Form 48 displays compact h:mm (12-hour format without AM/PM clutter since columns separate shifts)
  const raw = d.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Manila'
  })
  return raw.replace(/\s?(AM|PM)$/i, '')
}

function formatMonthPeriodTitle(startDateStr, endDateStr, monthIndex, year) {
  const monthNames = [
    'JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE',
    'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'
  ]
  const monthName = monthNames[monthIndex]

  if (startDateStr && endDateStr) {
    const [sy, sm, sd] = startDateStr.split('-').map(Number)
    const [ey, em, ed] = endDateStr.split('-').map(Number)
    const daysInMonth = new Date(year, monthIndex + 1, 0).getDate()

    if (sy === year && sm - 1 === monthIndex && ey === year && em - 1 === monthIndex) {
      if (sd === 1 && ed >= daysInMonth) {
        return { monthText: `${monthName} 1-${daysInMonth}`, yearText: `${year}` }
      }
      return { monthText: `${monthName} ${sd}-${ed}`, yearText: `${year}` }
    }
  }

  return { monthText: monthName, yearText: `${year}` }
}

function getMonthsInRange(startDateStr, endDateStr) {
  if (!startDateStr || !endDateStr) {
    const now = new Date()
    return [{ year: now.getFullYear(), monthIndex: now.getMonth() }]
  }
  const [sy, sm] = startDateStr.split('-').map(Number)
  const [ey, em] = endDateStr.split('-').map(Number)

  const months = []
  let y = sy
  let m = sm - 1
  while (y < ey || (y === ey && m <= em - 1)) {
    months.push({ year: y, monthIndex: m })
    m++
    if (m > 11) {
      m = 0
      y++
    }
    if (months.length >= 12) break
  }
  return months.length > 0 ? months : [{ year: sy, monthIndex: sm - 1 }]
}

/**
 * Draws one complete CSC Form No. 48 copy inside the bounding box [xOffset, xOffset + copyWidth]
 */
function drawSingleCSCForm48(doc, {
  xOffset,
  copyWidth,
  profile,
  recordsByDateKey,
  monthIndex,
  year,
  startDate,
  endDate
}) {
  const schedule = normalizeSchedule(profile?.work_schedule)
  const slots = getScheduleSlots(schedule)
  const officialHours = buildOfficialHoursLabel(schedule)
  const saturdaysLabel = schedule.saturdays_label || ''
  const { monthText, yearText } = formatMonthPeriodTitle(startDate, endDate, monthIndex, year)
  const centerX = xOffset + copyWidth / 2

  // Row 1: CSC Form No. 48
  doc.setFont('helvetica', 'italic')
  doc.setFontSize(7)
  doc.text('CSC Form No. 48', xOffset, 9)

  // Row 3: DAILY TIME RECORD
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.text('DAILY TIME RECORD', centerX, 14.5, { align: 'center' })

  // Row 5-6: Name & (NAME)
  const fullName = (profile?.full_name || 'N/A').toUpperCase()
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9.5)
  doc.text(fullName, centerX, 21.5, { align: 'center' })

  doc.setLineWidth(0.25)
  doc.line(xOffset + 12, 22.8, xOffset + copyWidth - 12, 22.8)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(6.5)
  doc.text('(NAME)', centerX, 25.5, { align: 'center' })

  // Row 7: For the month of ____ YEAR
  doc.setFontSize(8)
  doc.setFont('helvetica', 'normal')
  doc.text('For the month of', xOffset + 2, 30.2)
  doc.setFont('helvetica', 'bold')
  doc.text(`${monthText}   ${yearText}`, xOffset + 42, 30.2)
  doc.setLineWidth(0.2)
  doc.line(xOffset + 27, 31.2, xOffset + copyWidth - 4, 31.2)

  // Row 8-9: Official hours of arrival and departure { Regular days / Saturdays
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(6.8)
  doc.text('Official hours of arrival', xOffset + 2, 35.5)
  doc.text('and departure', xOffset + 2, 39)

  doc.setFontSize(13)
  doc.text('{', xOffset + 34, 38.6)

  doc.setFontSize(6.8)
  doc.text('Regular days', xOffset + 38, 35.5)
  doc.setFont('helvetica', 'bold')
  doc.text(officialHours.slice(0, 38), xOffset + 56, 35.5)
  doc.setFont('helvetica', 'normal')
  doc.line(xOffset + 55, 36.2, xOffset + copyWidth - 2, 36.2)

  doc.text('Saturdays', xOffset + 38, 39.2)
  if (saturdaysLabel) {
    doc.setFont('helvetica', 'bold')
    doc.text(saturdaysLabel.slice(0, 36), xOffset + 56, 39.2)
    doc.setFont('helvetica', 'normal')
  }
  doc.line(xOffset + 52, 39.9, xOffset + copyWidth - 2, 39.9)

  // Build 31-day table rows
  const mm = String(monthIndex + 1).padStart(2, '0')
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate()
  const rows = []
  let totalUndertimeMinutes = 0

  for (let d = 1; d <= 31; d++) {
    const dd = String(d).padStart(2, '0')
    const dateKey = `${year}-${mm}-${dd}`
    const dayInfo = d <= daysInMonth ? recordsByDateKey[dateKey] : null

    const getRecBySlot = (slotKey) => {
      if (!dayInfo || !slotKey) return null
      return dayInfo[slotKey] || null
    }

    const r1 = getRecBySlot(slots.slot1.key)
    const r2 = getRecBySlot(slots.slot2.key)

    let utHoursStr = ''
    let utMinsStr = ''
    if (dayInfo) {
      const ut = computeDayUndertimeMinutes(dayInfo, schedule)
      if (ut.totalMinutes > 0) {
        totalUndertimeMinutes += ut.totalMinutes
        utHoursStr = ut.hours > 0 ? String(ut.hours) : '0'
        utMinsStr = String(ut.minutes)
      }
    }

    rows.push([
      String(d),
      r1 ? formatDTRTime(r1.time_in) : '',
      r1 ? formatDTRTime(r1.time_out) : '',
      r2 ? formatDTRTime(r2.time_in) : '',
      r2 ? formatDTRTime(r2.time_out) : '',
      utHoursStr,
      utMinsStr
    ])
  }

  const totUtH = Math.floor(totalUndertimeMinutes / 60)
  const totUtM = totalUndertimeMinutes % 60
  rows.push([
    { content: 'TOTAL', colSpan: 5, styles: { halign: 'center', fontStyle: 'bold' } },
    { content: totalUndertimeMinutes > 0 ? String(totUtH) : '', styles: { halign: 'center', fontStyle: 'bold' } },
    { content: totalUndertimeMinutes > 0 ? String(totUtM) : '', styles: { halign: 'center', fontStyle: 'bold' } }
  ])

  // Column widths sum cleanly to copyWidth (~158 mm)
  const wDay = 12
  const wTime = 24
  const wUt = (copyWidth - wDay - wTime * 4) / 2 // ~25 mm each

  autoTable(doc, {
    startY: 42,
    margin: { left: xOffset, right: doc.internal.pageSize.getWidth() - (xOffset + copyWidth) },
    tableWidth: copyWidth,
    head: [
      [
        { content: 'DAY', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
        { content: slots.slot1.label, colSpan: 2, styles: { halign: 'center', valign: 'middle' } },
        { content: slots.slot2.label || ' ', colSpan: 2, styles: { halign: 'center', valign: 'middle' } },
        { content: 'UNDER TIME', colSpan: 2, styles: { halign: 'center', valign: 'middle' } }
      ],
      [
        { content: 'ARRIVAL', styles: { halign: 'center' } },
        { content: 'Departure', styles: { halign: 'center' } },
        { content: 'ARRIVAL', styles: { halign: 'center' } },
        { content: 'Departure', styles: { halign: 'center' } },
        { content: 'Hours', styles: { halign: 'center' } },
        { content: 'Minutes', styles: { halign: 'center' } }
      ]
    ],
    body: rows,
    theme: 'grid',
    styles: {
      fontSize: 6.4,
      cellPadding: { top: 0.52, right: 0.8, bottom: 0.52, left: 0.8 },
      lineColor: [60, 60, 60],
      lineWidth: 0.18,
      textColor: [20, 20, 20],
      valign: 'middle',
      halign: 'center',
      minCellHeight: 3.1
    },
    headStyles: {
      fillColor: [242, 244, 247],
      textColor: [15, 15, 15],
      fontStyle: 'bold',
      fontSize: 6.2,
      cellPadding: { top: 0.7, right: 0.6, bottom: 0.7, left: 0.6 },
      minCellHeight: 3.6
    },
    columnStyles: {
      0: { cellWidth: wDay, fontStyle: 'bold' },
      1: { cellWidth: wTime },
      2: { cellWidth: wTime },
      3: { cellWidth: wTime },
      4: { cellWidth: wTime },
      5: { cellWidth: wUt },
      6: { cellWidth: wUt }
    }
  })

  // Certification & Signatures below table
  let y = doc.lastAutoTable.finalY + 4

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(6.5)
  const certifyText =
    'I HEREBY CERTIFY on my honor that the above is a true and correct report of the hours of work performed, records which was made daily at the time of arrival and departure from office.'
  const certLines = doc.splitTextToSize(certifyText, copyWidth - 4)
  doc.text(certLines, xOffset + 2, y)

  y += certLines.length * 3 + 7
  doc.setLineWidth(0.25)
  doc.line(xOffset + 28, y, xOffset + copyWidth - 28, y)
  doc.setFontSize(7)
  doc.text('Signature', centerX, y + 3.2, { align: 'center' })

  y += 8.5
  doc.setFontSize(6.8)
  doc.text('Verified to the prescribed office hours.', xOffset + 2, y)

  y += 9
  doc.line(xOffset + 28, y, xOffset + copyWidth - 28, y)
  doc.setFontSize(6.8)
  doc.text('In Charge', centerX, y + 3.2, { align: 'center' })
}

export function generateDTRPDF(profile, attendanceRecords, startDate, endDate) {
  // Legal Landscape (355.6 x 215.9 mm): fits two side-by-side CSC Form No. 48 copies cleanly
  const doc = new jsPDF('l', 'mm', 'legal')
  const pageWidth = doc.internal.pageSize.getWidth()
  const pageHeight = doc.internal.pageSize.getHeight()

  const schedule = normalizeSchedule(profile?.work_schedule)

  // Filter records to range if provided, and bucket by Manila date & session
  const startBound = startDate ? new Date(`${startDate}T00:00:00+08:00`) : null
  const endBound = endDate ? new Date(`${endDate}T23:59:59+08:00`) : null

  const recordsByDateKey = {}
  ;(attendanceRecords || []).forEach((record) => {
    if (!record?.time_in) return
    const recDate = new Date(record.time_in)
    if (startBound && recDate < startBound) return
    if (endBound && recDate > endBound) return

    const dateKey = getManilaDateKey(record.time_in)
    if (!recordsByDateKey[dateKey]) {
      recordsByDateKey[dateKey] = {}
    }

    const session = classifyRecordSession(record, schedule)
    if (!recordsByDateKey[dateKey][session] || recDate < new Date(recordsByDateKey[dateKey][session].time_in)) {
      recordsByDateKey[dateKey][session] = record
    }
  })

  const months = getMonthsInRange(startDate, endDate)
  const sideMargin = 12
  const centerGap = 16
  const copyWidth = (pageWidth - sideMargin * 2 - centerGap) / 2 // ~157.8 mm each

  months.forEach(({ year, monthIndex }, idx) => {
    if (idx > 0) doc.addPage()

    // Left Copy (A-H)
    drawSingleCSCForm48(doc, {
      xOffset: sideMargin,
      copyWidth,
      profile,
      recordsByDateKey,
      monthIndex,
      year,
      startDate,
      endDate
    })

    // Vertical center cut guide
    doc.setDrawColor(180, 180, 180)
    doc.setLineDashPattern([2, 2], 0)
    doc.line(pageWidth / 2, 8, pageWidth / 2, pageHeight - 8)
    doc.setLineDashPattern([], 0)
    doc.setDrawColor(0, 0, 0)

    // Right Copy (J-R duplicate)
    drawSingleCSCForm48(doc, {
      xOffset: sideMargin + copyWidth + centerGap,
      copyWidth,
      profile,
      recordsByDateKey,
      monthIndex,
      year,
      startDate,
      endDate
    })
  })

  const cleanName = (profile?.full_name || 'Employee').replace(/\s+/g, '_')
  const fileName = `CSC_Form48_DTR_${cleanName}_${startDate || 'period'}_${endDate || 'end'}.pdf`
  doc.save(fileName)
}
