import { useState, useEffect } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { supabase } from '../lib/supabase'
import { User, MapPin, Phone, Camera, Lock, Save, RotateCcw, Building2, Briefcase, Shield } from 'lucide-react'
import { LeaveRequestPanel } from '../components/LeaveRequestPanel'
import { getContractStatusInfo } from '../utils/employmentStatus'
import {
  PageHeader,
  Card,
  CardHeader,
  CardBody,
  CardFooter,
  FormField,
  Input,
  Textarea,
  Button,
  AlertBanner,
  StatusBadge,
} from '../components/ui'

export function Profile() {
  const { profile, user, refreshProfile } = useAuth()
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState({ type: '', text: '' })

  const [formData, setFormData] = useState({
    full_name: '',
    department: '',
    position: '',
    address: '',
    phone: '',
    profile_picture: ''
  })

  const [passwordData, setPasswordData] = useState({
    newPassword: '',
    confirmPassword: ''
  })

  useEffect(() => {
    if (profile) {
      setFormData({
        full_name: profile.full_name || '',
        department: profile.department || '',
        position: profile.position || '',
        address: profile.address || '',
        phone: profile.phone || '',
        profile_picture: profile.profile_picture || ''
      })
    }
  }, [profile])

  const handleResetProfile = () => {
    if (!profile) return
    setFormData({
      full_name: profile.full_name || '',
      department: profile.department || '',
      position: profile.position || '',
      address: profile.address || '',
      phone: profile.phone || '',
      profile_picture: profile.profile_picture || ''
    })
    setMessage({ type: '', text: '' })
  }

  const handleProfileSubmit = async (e) => {
    e.preventDefault()
    if (!profile?.id) {
      setMessage({ type: 'error', text: 'No active profile found to update.' })
      return
    }

    setLoading(true)
    setMessage({ type: '', text: '' })

    try {
      const { error } = await supabase
        .from('profiles')
        .update({
          full_name: formData.full_name.trim(),
          department: formData.department.trim(),
          position: formData.position.trim(),
          address: formData.address.trim(),
          phone: formData.phone.trim(),
          profile_picture: formData.profile_picture
        })
        .eq('id', profile.id)

      if (error) throw error

      if (refreshProfile) {
        await refreshProfile()
      }

      setMessage({ type: 'success', text: 'Profile updated successfully!' })
    } catch (error) {
      console.error('Profile update error:', error)
      setMessage({ type: 'error', text: error.message || 'Failed to update profile' })
    } finally {
      setLoading(false)
    }
  }

  const handlePasswordChange = async (e) => {
    e.preventDefault()
    setLoading(true)
    setMessage({ type: '', text: '' })

    if (passwordData.newPassword !== passwordData.confirmPassword) {
      setMessage({ type: 'error', text: 'New passwords do not match' })
      setLoading(false)
      return
    }

    if (passwordData.newPassword.length < 6) {
      setMessage({ type: 'error', text: 'Password must be at least 6 characters' })
      setLoading(false)
      return
    }

    try {
      const { error } = await supabase.auth.updateUser({
        password: passwordData.newPassword
      })

      if (error) throw error

      setMessage({ type: 'success', text: 'Password changed successfully!' })
      setPasswordData({ newPassword: '', confirmPassword: '' })
    } catch (error) {
      console.error('Password change error:', error)
      setMessage({ type: 'error', text: error.message || 'Failed to change password' })
    } finally {
      setLoading(false)
    }
  }

  // Client-side image compression: converts to clean lightweight Data URL
  const handleImageUpload = (e) => {
    const file = e.target.files[0]
    if (!file) return

    setLoading(true)
    setMessage({ type: '', text: '' })

    const reader = new FileReader()
    reader.onload = (event) => {
      const img = new Image()
      img.onload = () => {
        const canvas = document.createElement('canvas')
        const maxDimension = 300
        let width = img.width
        let height = img.height

        if (width > height) {
          if (width > maxDimension) {
            height = Math.round((height * maxDimension) / width)
            width = maxDimension
          }
        } else {
          if (height > maxDimension) {
            width = Math.round((width * maxDimension) / height)
            height = maxDimension
          }
        }

        canvas.width = width
        canvas.height = height
        const ctx = canvas.getContext('2d')
        ctx.drawImage(img, 0, 0, width, height)

        const compressedDataUrl = canvas.toDataURL('image/jpeg', 0.85)
        setFormData(prev => ({ ...prev, profile_picture: compressedDataUrl }))
        setMessage({ type: 'success', text: 'Photo selected! Click "Save Changes" below to apply it.' })
        setLoading(false)
      }

      img.onerror = () => {
        setMessage({ type: 'error', text: 'Failed to process selected image file.' })
        setLoading(false)
      }

      img.src = event.target.result
    }

    reader.onerror = () => {
      setMessage({ type: 'error', text: 'Failed to read image file.' })
      setLoading(false)
    }

    reader.readAsDataURL(file)
  }

  return (
    <div className="space-y-5 animate-fade-in max-w-4xl mx-auto">
      <PageHeader
        badge={profile?.role === 'admin' ? 'Administrator Portal' : 'Employee Portal'}
        badgeIcon={profile?.role === 'admin' ? Shield : undefined}
        title="Profile Settings"
        subtitle="Manage your personal details, office assignment, and account security"
        actions={
          <StatusBadge status={profile?.status === 'approved' ? 'approved' : 'pending'}>
            {profile?.status === 'approved' ? 'Approved' : 'Pending'}
          </StatusBadge>
        }
      />

      {message.text && (
        <AlertBanner
          type={message.type === 'success' ? 'success' : 'error'}
          onDismiss={() => setMessage({ type: '', text: '' })}
        >
          {message.text}
        </AlertBanner>
      )}

      {/* Personal Information Section */}
      <Card>
        <form onSubmit={handleProfileSubmit}>
          <CardHeader
            title="Personal Information"
            subtitle="Keep your employee directory details accurate and up to date"
            icon={User}
          />
          <CardBody className="space-y-5">
            {/* Profile Summary & Photo Upload */}
            <div className="flex items-center gap-4 pb-5 border-b border-slate-200">
              <div className="relative shrink-0">
                {formData.profile_picture ? (
                  <img
                    src={formData.profile_picture}
                    alt="Profile"
                    className="w-20 h-20 rounded-panel object-cover border border-slate-200 shadow-panel"
                  />
                ) : (
                  <div className="w-20 h-20 rounded-panel bg-primary-50 flex items-center justify-center border border-primary-200 text-primary-700 font-bold text-2xl">
                    {formData.full_name ? formData.full_name[0].toUpperCase() : <User className="w-8 h-8" />}
                  </div>
                )}
                <label
                  className="absolute -bottom-1.5 -right-1.5 bg-primary-600 text-white p-1.5 rounded-control cursor-pointer hover:bg-primary-700 transition-colors border border-white shadow-panel"
                  title="Upload Photo"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleImageUpload}
                    className="hidden"
                  />
                </label>
              </div>
              <div className="min-w-0">
                <p className="text-base font-bold text-slate-900 truncate">
                  {profile?.full_name || 'Employee'}
                </p>
                <p className="text-xs text-slate-500 mt-0.5 truncate">
                  {[profile?.position, profile?.department].filter(Boolean).join(' · ') || 'No office assignment set'}
                </p>
                <p className="text-[11px] text-slate-400 mt-1">
                  Click the camera icon to change your profile photo
                </p>
              </div>
            </div>

            <FormField label="Full Name" htmlFor="profile-name" required>
              <Input
                id="profile-name"
                type="text"
                value={formData.full_name}
                onChange={(e) => setFormData({ ...formData, full_name: e.target.value })}
                placeholder="e.g. Juan Dela Cruz"
                required
              />
            </FormField>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField label="Department / Office" htmlFor="profile-dept">
                <div className="relative">
                  <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <Input
                    id="profile-dept"
                    type="text"
                    value={formData.department}
                    onChange={(e) => setFormData({ ...formData, department: e.target.value })}
                    className="pl-9"
                    placeholder="e.g. Municipal Health Office, Treasury..."
                  />
                </div>
              </FormField>

              <FormField label="Position / Designation" htmlFor="profile-pos">
                <div className="relative">
                  <Briefcase className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <Input
                    id="profile-pos"
                    type="text"
                    value={formData.position}
                    onChange={(e) => setFormData({ ...formData, position: e.target.value })}
                    className="pl-9"
                    placeholder="e.g. Administrative Officer..."
                  />
                </div>
              </FormField>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField
                label="Employment Status"
                htmlFor="profile-employment-status"
                hint="Managed by your administrator. Contact HR if your status changes."
              >
                <Input
                  id="profile-employment-status"
                  type="text"
                  value={profile?.employment_status || 'Not set'}
                  disabled
                />
              </FormField>

              {profile?.contract_end_date && (() => {
                const info = getContractStatusInfo(profile.contract_end_date)
                return (
                  <FormField
                    label="Contract End Date"
                    htmlFor="profile-contract-end"
                    hint={
                      info?.state === 'expired'
                        ? 'Contract expired — please coordinate with HR.'
                        : info?.state === 'expiring'
                          ? `Expires in ${info.daysLeft} day${info.daysLeft === 1 ? '' : 's'}.`
                          : 'Managed by your administrator.'
                    }
                  >
                    <Input
                      id="profile-contract-end"
                      type="text"
                      value={info?.label || String(profile.contract_end_date).slice(0, 10)}
                      disabled
                    />
                  </FormField>
                )
              })()}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField
                label="Email Address"
                htmlFor="profile-email"
                hint="Linked to your login credentials (read-only)."
              >
                <Input
                  id="profile-email"
                  type="email"
                  value={user?.email || profile?.email || ''}
                  disabled
                />
              </FormField>

              <FormField label="Phone / Mobile Number" htmlFor="profile-phone">
                <div className="relative">
                  <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <Input
                    id="profile-phone"
                    type="tel"
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    className="pl-9"
                    placeholder="e.g. 0912 345 6789"
                  />
                </div>
              </FormField>
            </div>

            <FormField label="Address" htmlFor="profile-address">
              <div className="relative">
                <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                <Textarea
                  id="profile-address"
                  value={formData.address}
                  onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                  rows={2}
                  className="pl-9"
                  placeholder="Enter your residence or office address"
                />
              </div>
            </FormField>
          </CardBody>
          <CardFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={handleResetProfile}
              disabled={loading}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={loading}
            >
              <Save className="w-3.5 h-3.5" />
              {loading ? 'Saving...' : 'Save Changes'}
            </Button>
          </CardFooter>
        </form>
      </Card>

      {/* Leaves & Holidays Section (staff accounts only) */}
      {profile?.role === 'user' && <LeaveRequestPanel />}

      {/* Account Security / Change Password Section */}
      <Card>
        <form onSubmit={handlePasswordChange}>
          <CardHeader
            title="Account Security"
            subtitle="Update your password regularly to keep your account protected"
            icon={Lock}
          />
          <CardBody className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="New Password" htmlFor="new-password" required>
              <Input
                id="new-password"
                type="password"
                value={passwordData.newPassword}
                onChange={(e) => setPasswordData({ ...passwordData, newPassword: e.target.value })}
                placeholder="Min. 6 characters"
                required
              />
            </FormField>

            <FormField label="Confirm New Password" htmlFor="confirm-password" required>
              <Input
                id="confirm-password"
                type="password"
                value={passwordData.confirmPassword}
                onChange={(e) => setPasswordData({ ...passwordData, confirmPassword: e.target.value })}
                placeholder="Re-enter new password"
                required
              />
            </FormField>
          </CardBody>
          <CardFooter>
            <Button
              type="submit"
              variant="primary"
              disabled={loading}
            >
              <Lock className="w-3.5 h-3.5" />
              {loading ? 'Updating...' : 'Change Password'}
            </Button>
          </CardFooter>
        </form>
      </Card>
    </div>
  )
}
