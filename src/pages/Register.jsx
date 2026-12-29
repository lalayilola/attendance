import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { Eye, EyeOff, Building2, Briefcase, ShieldCheck } from 'lucide-react'
import { AlertBanner, Button, FormField, Input, Select } from '../components/ui'
import { fetchDepartments } from '../utils/departments'
import { EMPLOYMENT_STATUS_OPTIONS } from '../utils/employmentStatus'

export function Register() {
  const [fullName, setFullName] = useState('')
  const [gender, setGender] = useState('')
  const [employmentStatus, setEmploymentStatus] = useState('')
  const [department, setDepartment] = useState('')
  const [position, setPosition] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)
  const [loading, setLoading] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [departmentOptions, setDepartmentOptions] = useState([])
  const { signUp } = useAuth()
  const navigate = useNavigate()

  const goToLogin = (e) => {
    e.preventDefault()
    if (leaving) return
    setLeaving(true)
    setTimeout(() => navigate('/login'), 200)
  }

  // Department choices come from the admin-managed Departments page
  useEffect(() => {
    fetchDepartments().then(list => setDepartmentOptions(list))
  }, [])

  const capitalizeWords = (value) =>
    value.replace(/(^|\s)([a-z])/g, (_, space, char) => `${space}${char.toUpperCase()}`)

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setSuccess(false)

    if (!gender) {
      setError('Please select Male or Female')
      return
    }

    if (!employmentStatus) {
      setError('Please select your Employment Status')
      return
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match')
      return
    }

    if (password.length < 6) {
      setError('Password must be at least 6 characters')
      return
    }

    setLoading(true)

    try {
      const { error } = await signUp(email, password, fullName.trim(), department.trim(), position.trim(), gender, employmentStatus)
      if (error) throw error
      setSuccess(true)
      setTimeout(() => {
        navigate('/login')
      }, 2000)
    } catch (error) {
      setError(error.message || 'Failed to create account')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Subtle Civic Top Bar */}
      <div className="h-[3px] w-full bg-primary-700 shrink-0" />

      <div className={`relative flex-1 grid grid-cols-1 lg:grid-cols-2 ${leaving ? 'animate-auth-exit' : 'animate-auth-enter'}`}>
        {/* Exact center divider line shared identically with Login */}
        <div
          aria-hidden="true"
          className="hidden lg:block absolute inset-y-0 left-1/2 -translate-x-1/2 w-px bg-slate-200 pointer-events-none z-10"
        />
        {/* Left Side: Large Slowly Rotating Municipal Seal (laptop/desktop only) */}
        <div className="hidden lg:flex flex-col items-center justify-center p-10 bg-white">
          <div className="w-72 h-72 xl:w-80 xl:h-80 rounded-full overflow-hidden flex items-center justify-center bg-white">
            <img
              src="/Municipality of Malimono Seal.png"
              alt="Municipality of Malimono Seal"
              className="w-full h-full object-contain rounded-full animate-seal-spin select-none mix-blend-multiply"
            />
          </div>
          <div className="mt-8 text-center">
            <p className="text-xs font-semibold uppercase tracking-widest text-primary-700">
              Province of Surigao del Norte
            </p>
            <h2 className="text-2xl font-bold text-slate-900 tracking-tight mt-1">
              Municipality of Malimono
            </h2>
            <p className="text-sm text-slate-500 mt-1">
              Official Attendance Monitoring System
            </p>
          </div>
        </div>

        {/* Right Side: Register Section (centered on mobile, right column on laptop) */}
        <div className="flex items-center justify-center p-4 sm:p-6 lg:p-10">
          <div className="max-w-lg w-full">
            <div className="ui-card overflow-hidden">
              {/* Institutional Brand Header */}
              <div className="px-6 pt-6 pb-5 border-b border-slate-200 bg-slate-50/70 text-center lg:text-left">
                {/* Inline logo shown on mobile only; large rotating seal sits on the left on laptop */}
                <Link to="/login" className="inline-block mb-2.5 lg:hidden">
                  <img
                    src="/Municipality of Malimono Seal.png"
                    alt="Municipality of Malimono Seal"
                    className="w-16 h-16 object-contain mx-auto"
                  />
                </Link>
                <p className="text-[11px] font-semibold text-primary-700 uppercase tracking-wider">
                  Municipality of Malimono
                </p>
                <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight mt-0.5">
                  Employee Registration
                </h1>
                <p className="text-xs text-slate-500 mt-1">
                  Create an account to receive your attendance QR code
                </p>
              </div>

            <div className="p-6 sm:p-7 space-y-4">
              {error && (
                <AlertBanner type="error" onDismiss={() => setError('')}>
                  {error}
                </AlertBanner>
              )}

              {success && (
                <AlertBanner type="success">
                  Account created successfully! It will be activated once an administrator approves it. Redirecting to login...
                </AlertBanner>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                <FormField label="Full Name" htmlFor="fullName" required>
                  <Input
                    id="fullName"
                    type="text"
                    autoCapitalize="words"
                    value={fullName}
                    onChange={(e) => setFullName(capitalizeWords(e.target.value))}
                    required
                    placeholder="e.g. Juan Dela Cruz"
                  />
                </FormField>

                <FormField label="Sex / Gender" required>
                  <div className="grid grid-cols-2 gap-2.5">
                    {['Male', 'Female'].map((option) => (
                      <button
                        key={option}
                        type="button"
                        onClick={() => setGender(option)}
                        className={`py-2 px-3 rounded-control border text-xs sm:text-sm font-semibold transition-colors ${
                          gender === option
                            ? 'bg-primary-50 border-primary-600 text-primary-800'
                            : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {option}
                      </button>
                    ))}
                  </div>
                </FormField>

                <FormField label="Employment Status" htmlFor="employmentStatus" required>
                  <Select
                    id="employmentStatus"
                    value={employmentStatus}
                    onChange={(e) => setEmploymentStatus(e.target.value)}
                    required
                  >
                    <option value="">-- Select employment status --</option>
                    {EMPLOYMENT_STATUS_OPTIONS.map((status) => (
                      <option key={status} value={status}>{status}</option>
                    ))}
                  </Select>
                </FormField>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <FormField label="Department / Office" htmlFor="department" required>
                    {departmentOptions.length > 0 ? (
                      <div className="relative">
                        <Building2 size={14} className="text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
                        <select
                          id="department"
                          value={department}
                          onChange={(e) => setDepartment(e.target.value)}
                          required
                          className="w-full pl-9 pr-3 py-2 rounded-control border border-slate-300 bg-white text-sm text-slate-900 focus:ring-2 focus:ring-primary-500 focus:border-transparent appearance-none"
                        >
                          <option value="">-- Select your department / office --</option>
                          {departmentOptions.map((dept) => (
                            <option key={dept.id} value={dept.name}>{dept.name}</option>
                          ))}
                        </select>
                      </div>
                    ) : (
                      <>
                        <div className="relative">
                          <Building2 size={14} className="text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <Input
                            id="department"
                            type="text"
                            autoCapitalize="words"
                            value={department}
                            onChange={(e) => setDepartment(capitalizeWords(e.target.value))}
                            required
                            className="pl-9"
                            placeholder="e.g. Treasury Office"
                          />
                        </div>
                        <p className="text-[10px] text-slate-500 mt-1">
                          Departments list unavailable (not loaded or none declared yet) — type it for now; the dropdown activates automatically once the admin departments are reachable.
                        </p>
                      </>
                    )}
                  </FormField>

                  <FormField label="Position / Designation" htmlFor="position" required>
                    <div className="relative">
                      <Briefcase size={14} className="text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <Input
                        id="position"
                        type="text"
                        autoCapitalize="words"
                        value={position}
                        onChange={(e) => setPosition(capitalizeWords(e.target.value))}
                        required
                        className="pl-9"
                        placeholder="e.g. Administrative Officer"
                      />
                    </div>
                  </FormField>
                </div>

                <FormField label="Email Address" htmlFor="email" required>
                  <Input
                    id="email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    placeholder="name@malimono.gov.ph"
                  />
                </FormField>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <FormField label="Password" htmlFor="password" required>
                    <div className="relative">
                      <Input
                        id="password"
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                        className="pr-10"
                        placeholder="Min. 6 characters"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 transition-colors"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </FormField>

                  <FormField label="Confirm Password" htmlFor="confirmPassword" required>
                    <div className="relative">
                      <Input
                        id="confirmPassword"
                        type={showConfirmPassword ? 'text' : 'password'}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        required
                        className="pr-10"
                        placeholder="Re-enter password"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 transition-colors"
                        aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                      >
                        {showConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </FormField>
                </div>

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  disabled={loading}
                  className="w-full"
                >
                  {loading ? (
                    <>
                      <span className="w-4 h-4 rounded-full border-2 border-white/40 border-t-white animate-spin" />
                      Creating Account...
                    </>
                  ) : (
                    'Create Account'
                  )}
                </Button>
              </form>

              <p className="text-center text-xs text-slate-600 pt-1">
                Already have an account?{' '}
                <Link
                  to="/login"
                  onClick={goToLogin}
                  className="text-primary-700 hover:text-primary-800 font-semibold hover:underline"
                >
                  Sign in here
                </Link>
              </p>
            </div>
          </div>

            <p className="mt-4 flex items-center justify-center gap-1.5 text-[11px] text-slate-500">
              <ShieldCheck className="w-3.5 h-3.5 text-primary-600" />
              New accounts require administrator approval before scanning
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
