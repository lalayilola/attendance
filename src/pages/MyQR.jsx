import { useAuth } from '../contexts/AuthContext'
import { Link } from 'react-router-dom'
import { QRCodeSVG } from 'qrcode.react'
import { Download, Share2, Printer, QrCode, AlertCircle, Shield, User } from 'lucide-react'
import { useRef, useState } from 'react'
import {
  PageHeader,
  Card,
  CardHeader,
  CardBody,
  AlertBanner,
  Button,
  StatusBadge,
} from '../components/ui'

export function MyQR() {
  const { profile } = useAuth()
  const qrRef = useRef(null)
  const [downloading, setDownloading] = useState(false)
  const [feedback, setFeedback] = useState({ type: 'success', text: '' })

  const getQRBlob = () => {
    return new Promise((resolve, reject) => {
      const container = qrRef.current
      if (!container) return reject(new Error('QR element not ready'))

      const svgElement = container.querySelector('svg') || (container.tagName?.toLowerCase() === 'svg' ? container : null)
      if (!svgElement) return reject(new Error('SVG element not found'))

      const clonedSvg = svgElement.cloneNode(true)
      clonedSvg.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
      clonedSvg.setAttribute('width', '600')
      clonedSvg.setAttribute('height', '600')

      const svgXml = new XMLSerializer().serializeToString(clonedSvg)
      const svgBlob = new Blob([svgXml], { type: 'image/svg+xml;charset=utf-8' })
      const blobUrl = URL.createObjectURL(svgBlob)

      const img = new Image()
      img.onload = () => {
        const canvas = document.createElement('canvas')
        const size = 600
        canvas.width = size
        canvas.height = size
        const ctx = canvas.getContext('2d')

        // Pure white background for high scan contrast
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, size, size)
        ctx.drawImage(img, 0, 0, size, size)
        URL.revokeObjectURL(blobUrl)

        canvas.toBlob((blob) => {
          if (blob) resolve(blob)
          else reject(new Error('Canvas toBlob conversion failed'))
        }, 'image/png')
      }

      img.onerror = () => {
        URL.revokeObjectURL(blobUrl)
        resolve(svgBlob)
      }

      img.src = blobUrl
    })
  }

  const downloadQR = async () => {
    try {
      setDownloading(true)
      const blob = await getQRBlob()
      const isPng = blob.type === 'image/png'
      const ext = isPng ? 'png' : 'svg'
      const url = URL.createObjectURL(blob)
      const cleanName = (profile?.full_name || 'attendance-qr').replace(/\s+/g, '-').toLowerCase()

      const link = document.createElement('a')
      link.href = url
      link.download = `qr-code-${cleanName}.${ext}`
      document.body.appendChild(link)
      link.click()

      setTimeout(() => {
        document.body.removeChild(link)
        URL.revokeObjectURL(url)
        setDownloading(false)
        setFeedback({ type: 'success', text: 'QR code downloaded successfully.' })
        setTimeout(() => setFeedback({ type: 'success', text: '' }), 3500)
      }, 300)
    } catch (err) {
      console.error('Download error:', err)
      setDownloading(false)
      setFeedback({ type: 'error', text: 'Failed to download QR code. Please try taking a screenshot.' })
    }
  }

  const shareQR = async () => {
    try {
      const blob = await getQRBlob()
      const cleanName = (profile?.full_name || 'attendance').replace(/\s+/g, '-').toLowerCase()
      const file = new File([blob], `qr-code-${cleanName}.png`, { type: 'image/png' })

      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: 'My Attendance QR Code',
          text: `Attendance QR code for ${profile?.full_name}`,
        })
      } else {
        downloadQR()
      }
    } catch (err) {
      if (err.name !== 'AbortError') {
        downloadQR()
      }
    }
  }

  const printQR = () => {
    window.print()
  }

  if (profile?.role === 'admin') {
    return (
      <div className="max-w-xl mx-auto py-8 animate-fade-in">
        <Card>
          <CardBody className="py-10 text-center space-y-4">
            <div className="w-14 h-14 bg-primary-50 border border-primary-200 rounded-panel flex items-center justify-center mx-auto text-primary-700">
              <Shield size={28} />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900 tracking-tight">Administrator Account</h2>
              <p className="text-slate-600 text-sm max-w-md mx-auto mt-1.5 leading-relaxed">
                As an administrator, you manage staff and oversee municipality attendance records. Admin accounts do not have an attendance QR code and do not log time in or time out.
              </p>
            </div>
            <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-2.5">
              <Link
                to="/history"
                className="ui-btn ui-btn-primary w-full sm:w-auto"
              >
                View Staff Attendance Logs
              </Link>
              <Link
                to="/admin"
                className="ui-btn ui-btn-secondary w-full sm:w-auto"
              >
                Manage Staff Directory
              </Link>
            </div>
          </CardBody>
        </Card>
      </div>
    )
  }

  if (!profile?.qr_token) {
    return (
      <div className="space-y-5 animate-fade-in">
        <PageHeader
          title="My QR Code"
          subtitle="Your unique municipal attendance identification code"
        />
        <Card>
          <CardBody className="py-12 flex flex-col items-center justify-center text-center">
            <div className="w-12 h-12 rounded-panel bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mb-3">
              <AlertCircle className="w-6 h-6" />
            </div>
            <p className="text-sm font-semibold text-slate-900">QR code not available</p>
            <p className="text-xs text-slate-500 mt-1">Please ensure your profile is approved and fully loaded.</p>
          </CardBody>
        </Card>
      </div>
    )
  }

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="print:hidden">
        <PageHeader
          badge="Employee Portal"
          title="My QR Code"
          subtitle="Present this code at the attendance terminal or mobile scanner to record Time In / Time Out"
          actions={
            <StatusBadge status={profile.status === 'approved' ? 'approved' : 'pending'}>
              {profile.status === 'approved' ? 'Active ID' : 'Pending'}
            </StatusBadge>
          }
        />
      </div>

      {feedback.text && (
        <div className="print:hidden">
          <AlertBanner
            type={feedback.type}
            onDismiss={() => setFeedback({ type: 'success', text: '' })}
          >
            {feedback.text}
          </AlertBanner>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Primary Focus: Official Printable Municipal QR Pass */}
        <div className="lg:col-span-6">
          <Card className="overflow-hidden border-slate-300">
            <div className="h-1.5 w-full bg-primary-700" />
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/70 flex items-center justify-center gap-3 text-center">
              <img
                src="/Municipality of Malimono Seal.png"
                alt="Municipality of Malimono Seal"
                className="w-10 h-10 object-contain shrink-0"
              />
              <div className="text-left">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-primary-700">
                  Municipality of Malimono
                </p>
                <p className="text-sm font-bold text-slate-900 leading-tight">
                  Official Attendance QR Pass
                </p>
              </div>
            </div>

            <CardBody className="flex flex-col items-center py-7 px-6">
              {/* High-contrast scannable QR container */}
              <div className="bg-white p-4 sm:p-5 rounded-panel border-2 border-slate-200 shadow-panel">
                <div ref={qrRef} className="inline-block bg-white">
                  <QRCodeSVG
                    value={profile.qr_token}
                    size={240}
                    level="H"
                    includeMargin={true}
                    fgColor="#1a1f4d"
                    bgColor="#ffffff"
                  />
                </div>
              </div>

              <div className="text-center mt-5">
                <p className="text-lg font-bold text-slate-900 leading-tight">{profile.full_name}</p>
                {(profile.department || profile.position) && (
                  <p className="text-xs text-slate-600 mt-1 font-medium">
                    {[profile.position, profile.department].filter(Boolean).join(' · ')}
                  </p>
                )}
              </div>

              {/* Action Buttons (hidden when printing) */}
              <div className="print:hidden mt-6 pt-5 border-t border-slate-200 w-full flex flex-wrap items-center justify-center gap-2.5">
                <Button
                  variant="primary"
                  onClick={downloadQR}
                  disabled={downloading}
                  className="flex-1 min-w-[140px]"
                >
                  <Download size={16} />
                  {downloading ? 'Saving...' : 'Download PNG'}
                </Button>

                <Button
                  variant="secondary"
                  onClick={printQR}
                  className="flex-1 min-w-[110px]"
                >
                  <Printer size={16} />
                  Print Pass
                </Button>

                {typeof navigator !== 'undefined' && 'share' in navigator && (
                  <Button
                    variant="secondary"
                    onClick={shareQR}
                    title="Share or Save to Photos"
                    aria-label="Share QR code"
                    className="px-3"
                  >
                    <Share2 size={16} />
                  </Button>
                )}
              </div>
            </CardBody>
          </Card>
        </div>

        {/* Supporting Details & Instructions (hidden when printing) */}
        <div className="lg:col-span-6 space-y-5 print:hidden">
          <Card>
            <CardHeader
              title="Employee Information"
              subtitle="Details linked to this QR identification code"
              icon={User}
            />
            <CardBody className="divide-y divide-slate-100 py-2">
              <div className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                <span className="text-xs font-medium text-slate-500">Full Name</span>
                <span className="text-sm font-semibold text-slate-900">{profile.full_name}</span>
              </div>
              <div className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                <span className="text-xs font-medium text-slate-500">Email Address</span>
                <span className="text-sm font-medium text-slate-800 break-all">{profile.email}</span>
              </div>
              {profile.department && (
                <div className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                  <span className="text-xs font-medium text-slate-500">Department / Office</span>
                  <span className="text-sm font-semibold text-slate-900">{profile.department}</span>
                </div>
              )}
              {profile.position && (
                <div className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                  <span className="text-xs font-medium text-slate-500">Position / Designation</span>
                  <span className="text-sm font-medium text-slate-800">{profile.position}</span>
                </div>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="How to Use Your QR Code"
              icon={QrCode}
            />
            <CardBody>
              <ol className="space-y-2.5 text-xs sm:text-sm text-slate-700 list-decimal list-inside">
                <li>Select <strong>TIME IN</strong> or <strong>TIME OUT</strong> on the attendance terminal or scanner.</li>
                <li>Hold this QR code steady in front of the scanner camera until it confirms.</li>
                <li>Download or print this pass for quick access even without an internet connection.</li>
              </ol>
            </CardBody>
          </Card>

          <AlertBanner type="warning" title="Security Notice">
            Keep your QR code secure and do not share screenshots with others. It uniquely identifies your official attendance record.
          </AlertBanner>
        </div>
      </div>
    </div>
  )
}
