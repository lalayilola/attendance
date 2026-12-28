import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import {
  normalizeSchedule,
  classifyRecordSession,
  getScheduleSlots,
  getManilaDateKey
} from './scheduleUtils'

function formatDTRTime(dateString) {
  if (!dateString) return ''
  const d = new Date(dateString)
  return d.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Manila'
  })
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
 * Draws a crisp horizontal double-line border matching Excel's "double" border style.
 */
function drawDoubleHLine(doc, x1, x2, y) {
  doc.setDrawColor(0, 0, 0)
  doc.setLineWidth(0.18)
  doc.line(x1, y - 0.35, x2, y - 0.35)
  doc.line(x1, y + 0.35, x2, y + 0.35)
}

/**
 * Draws one complete CSC Form No. 48 copy inside [xOffset, xOffset + copyWidth]
 * matching DTR_-_BLANK_template.xlsx (Portrait Folio 8.5x13 in, two side-by-side copies).
 */
function drawSingleCSCForm48(doc, {
  xOffset,
  copyWidth,
  profile,
  recordsByDateKey,
  monthIndex,
  year,
  startDate,
  endDate,
  options = {}
}) {
  const schedule = normalizeSchedule(profile?.work_schedule)
  const slots = getScheduleSlots(schedule)
  // Official-hours fields are intentionally blank unless an admin types them:
  // no automatic schedule-derived text is printed on the form.
  const regularDaysText = String(options.regularDays || '').trim()
  const saturdaysLabel = String(options.saturdays || '').trim()
  const { monthText, yearText } = formatMonthPeriodTitle(startDate, endDate, monthIndex, year)
  const centerX = xOffset + copyWidth / 2

  // Column widths proportional to Excel A..H (3.0, 7.16, 7.66, 7.16, 7.83, 7.16, 7.0 -> 46.97 units)
  const wDay = 6.0
  const wAmIn = 14.2
  const wAmOut = 15.2
  const wPmIn = 14.2
  const wPmOut = 15.5
  const wUtH = 14.2
  const wUtM = copyWidth - (wDay + wAmIn + wAmOut + wPmIn + wPmOut + wUtH) // ~13.7 mm

  // Exact y-coordinates converted from Excel row heights (pt * 0.335 mm at 95% scale, top margin ~7 mm)
  const yTop = 7.0

  // Row 1: CSC Form No. 48 (Calibri 11 -> ~8.5pt compact in 93mm copy)
  doc.setTextColor(0, 0, 0)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.2)
  doc.text('CSC Form No. 48', xOffset, yTop + 3.6)

  // Row 3: DAILY TIME RECORD (14pt Excel -> ~11.5pt)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11.5)
  doc.text('DAILY TIME RECORD', centerX, yTop + 12.6, { align: 'center' })

  // Row 5-6: Name & (NAME) with thin bottom border across B5:G5
  const fullName = (profile?.full_name || 'N/A').toUpperCase()
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9.2)
  doc.text(fullName, centerX, yTop + 21.0, { align: 'center' })

  doc.setDrawColor(0, 0, 0)
  doc.setLineWidth(0.22)
  doc.line(xOffset + wDay, yTop + 22.0, xOffset + copyWidth - 2.5, yTop + 22.0)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.2)
  doc.text('(NAME)', centerX, yTop + 25.2, { align: 'center' })

  // Row 7: For the month of ____ YEAR
  doc.setFontSize(8.0)
  doc.setFont('helvetica', 'normal')
  doc.text('For the month of', xOffset, yTop + 30.2)
  doc.setFont('helvetica', 'bold')
  doc.text(`${monthText}   ${yearText}`, xOffset + 25, yTop + 30.2)

  // Row 8-9: Official hours of arrival and departure { Regular days / Saturdays
  const yRow8Base = yTop + 35.3
  const yRow9Base = yTop + 39.8
  const colCend = xOffset + wDay + wAmIn + wAmOut // ~35.4 mm

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.4)
  doc.text('Official hours of arrival', xOffset, yRow8Base)
  doc.text('and departure', xOffset, yRow9Base)

  // Double bottom border under A8:C9 (exact Excel template style)
  drawDoubleHLine(doc, xOffset, colCend, yRow9Base + 1.3)

  // Curly brace "}" between A8:C9 and D8:H9 (matching Excel text box C8:D9)
  doc.setFontSize(15)
  doc.text('}', colCend - 0.8, yRow8Base + 3.8)

  doc.setFontSize(7.2)
  doc.text('Regular days', colCend + 2.8, yRow8Base)
  doc.setLineWidth(0.18)
  doc.line(colCend + 19.0, yRow8Base + 0.7, xOffset + copyWidth, yRow8Base + 0.7)
  if (regularDaysText) {
    doc.setFont('helvetica', 'bold')
    doc.text(regularDaysText.slice(0, 26), colCend + 19.5, yRow8Base)
    doc.setFont('helvetica', 'normal')
  }

  doc.text('Saturdays', colCend + 2.8, yRow9Base)
  if (saturdaysLabel) {
    doc.setFont('helvetica', 'bold')
    doc.text(saturdaysLabel.slice(0, 26), colCend + 16.5, yRow9Base)
    doc.setFont('helvetica', 'normal')
  }
  doc.line(colCend + 16.0, yRow9Base + 0.7, xOffset + copyWidth, yRow9Base + 0.7)

  // Build 31-day table rows
  const mm = String(monthIndex + 1).padStart(2, '0')
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate()
  const rows = []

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

    rows.push([
      String(d),
      r1 ? formatDTRTime(r1.time_in) : '',
      r1 ? formatDTRTime(r1.time_out) : '',
      r2 ? formatDTRTime(r2.time_in) : '',
      r2 ? formatDTRTime(r2.time_out) : '',
      '',
      ''
    ])
  }

  rows.push([
    { content: 'TOTAL', colSpan: 5, styles: { halign: 'center', fontStyle: 'bold' } },
    { content: '', styles: { halign: 'center' } },
    { content: '', styles: { halign: 'center' } }
  ])

  const tableStartY = yRow9Base + 2.6
  let totalTopY = null

  autoTable(doc, {
    startY: tableStartY,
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
        { content: 'ARRIVAL', styles: { halign: 'center', valign: 'middle' } },
        { content: 'Departure', styles: { halign: 'center', valign: 'middle' } },
        { content: 'ARRIVAL', styles: { halign: 'center', valign: 'middle' } },
        { content: 'Departure', styles: { halign: 'center', valign: 'middle' } },
        { content: 'Hours', styles: { halign: 'center', valign: 'middle' } },
        { content: 'Minutes', styles: { halign: 'center', valign: 'middle' } }
      ]
    ],
    body: rows,
    theme: 'grid',
    styles: {
      fontSize: 6.3,
      cellPadding: { top: 0.55, right: 0.3, bottom: 0.55, left: 0.3 },
      lineColor: [0, 0, 0],
      lineWidth: 0.16,
      textColor: [0, 0, 0],
      fillColor: [255, 255, 255],
      valign: 'middle',
      halign: 'center',
      minCellHeight: 4.35
    },
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      fontStyle: 'normal',
      fontSize: 6.4,
      cellPadding: { top: 1.4, right: 0.3, bottom: 1.4, left: 0.3 },
      minCellHeight: 6.0,
      lineColor: [0, 0, 0],
      lineWidth: 0.18
    },
    columnStyles: {
      0: { cellWidth: wDay },
      1: { cellWidth: wAmIn },
      2: { cellWidth: wAmOut },
      3: { cellWidth: wPmIn },
      4: { cellWidth: wPmOut },
      5: { cellWidth: wUtH },
      6: { cellWidth: wUtM }
    },
    didParseCell: (data) => {
      if (data.section === 'head' && data.row.index === 0) {
        data.cell.styles.lineWidth = { top: 0, right: 0.18, bottom: 0.18, left: 0.18 }
      }
      if (data.section === 'body' && data.row.index === 30) {
        data.cell.styles.lineWidth = { top: 0.16, right: 0.16, bottom: 0, left: 0.16 }
      }
      // TOTAL row (index 31) height = 16pt (~5.4 mm), no single top line so double line renders cleanly
      if (data.section === 'body' && data.row.index === 31) {
        data.cell.styles.minCellHeight = 5.4
        data.cell.styles.lineWidth = { top: 0, right: 0.16, bottom: 0.16, left: 0.16 }
      }
    },
    didDrawCell: (data) => {
      if (data.section === 'body' && data.row.index === 31 && data.column.index === 0) {
        totalTopY = data.cell.y
      }
    }
  })

  // Draw double-line top border on Row 10 (table top) and Row 44 (TOTAL top) to match Excel (2 lines only)
  drawDoubleHLine(doc, xOffset, xOffset + copyWidth, tableStartY)
  const finalY = doc.lastAutoTable.finalY
  drawDoubleHLine(doc, xOffset, xOffset + copyWidth, totalTopY ?? (finalY - 5.4))

  // Row 45-47: Certification text (italic, centered, wrapped)
  let y = finalY + 3.5
  doc.setFont('helvetica', 'italic')
  doc.setFontSize(7.2)
  const certifyText =
    'I HEREBY CERTIFY on my honor that the above is a true and correct report of the hours of work performed, records which was made daily at the time of arrival and departure from office.'
  const certLines = doc.splitTextToSize(certifyText, copyWidth - 2)
  doc.text(certLines, centerX, y, { align: 'center' })

  // Row 48-49: Signature
  y += certLines.length * 3.1 + 5.5
  doc.setFont('helvetica', 'normal')
  doc.setLineWidth(0.2)
  doc.line(xOffset + 18, y, xOffset + copyWidth - 18, y)
  doc.setFontSize(7.4)
  doc.text('Signature', centerX, y + 3.4, { align: 'center' })

  // Row 50: Verified to the prescribed office hours.
  y += 8.2
  doc.setFontSize(7.6)
  doc.text('Verified to the prescribed office hours.', centerX, y, { align: 'center' })

  // Row 52-53: In Charge (admin-supplied name printed above the line,
  // position/designation caption below it; falls back to plain "In Charge")
  y += 9.5
  doc.line(xOffset + 18, y, xOffset + copyWidth - 18, y)
  doc.setFontSize(7.4)
  const inChargeName = String(options.inChargeName || '').trim()
  const inChargePosition = String(options.inChargePosition || '').trim()
  const inChargeCaption =
    String(options.inChargeLabel || '').trim() || inChargePosition || 'In Charge'
  if (inChargeName) {
    doc.setFont('helvetica', 'bold')
    doc.text(inChargeName.toUpperCase(), centerX, y - 1.1, { align: 'center' })
    doc.setFont('helvetica', 'normal')
  }
  doc.text(inChargeCaption, centerX, y + 3.4, { align: 'center' })
}

export function generateDTRPDF(profile, attendanceRecords, startDate, endDate, options = {}) {
  // Portrait Folio (8.5 x 13 in = 215.9 x 330.2 mm) matching DTR_-_BLANK_template.xlsx (paperSize=14, portrait)
  const doc = new jsPDF('p', 'mm', [215.9, 330.2])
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
  const leftMargin = 10.16 // 0.4 in (exact Excel left margin)
  const rightMargin = 8.0
  const centerGap = 11.74  // Column I (~6.66 Excel units)
  const copyWidth = (pageWidth - leftMargin - rightMargin - centerGap) / 2 // 93.0 mm each

  months.forEach(({ year, monthIndex }, idx) => {
    if (idx > 0) doc.addPage()

    // Left Copy (A-H)
    drawSingleCSCForm48(doc, {
      xOffset: leftMargin,
      copyWidth,
      profile,
      recordsByDateKey,
      monthIndex,
      year,
      startDate,
      endDate,
      options
    })

    // Vertical center cut guide
    doc.setDrawColor(190, 190, 190)
    doc.setLineDashPattern([2, 2], 0)
    doc.line(leftMargin + copyWidth + centerGap / 2, 7, leftMargin + copyWidth + centerGap / 2, pageHeight - 10)
    doc.setLineDashPattern([], 0)
    doc.setDrawColor(0, 0, 0)

    // Right Copy (J-R duplicate)
    drawSingleCSCForm48(doc, {
      xOffset: leftMargin + copyWidth + centerGap,
      copyWidth,
      profile,
      recordsByDateKey,
      monthIndex,
      year,
      startDate,
      endDate,
      options
    })
  })

  const cleanName = (profile?.full_name || 'Employee').replace(/\s+/g, '_')
  const fileName = `CSC_Form48_DTR_${cleanName}_${startDate || 'period'}_${endDate || 'end'}.pdf`
  doc.save(fileName)
}
