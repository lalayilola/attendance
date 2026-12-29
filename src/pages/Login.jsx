import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { Eye, EyeOff, ShieldCheck } from 'lucide-react'
import { AlertBanner, Button, FormField, Input } from '../components/ui'

export function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const { signIn } = useAuth()
  const navigate = useNavigate()

  const goToRegister = (e) => {
    e.preventDefault()
    if (leaving) return
    setLeaving(true)
    setTimeout(() => navigate('/register'), 200)
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setLoading(true)

    try {
      const { error } = await signIn(email, password)
      if (error) throw error
      navigate('/dashboard')
    } catch (error) {
      setError(error.message || 'Failed to sign in')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Subtle Civic Top Bar */}
      <div className="h-[3px] w-full bg-primary-700 shrink-0" />

      <div className={`relative flex-1 grid grid-cols-1 lg:grid-cols-2 ${leaving ? 'animate-auth-exit' : 'animate-auth-enter'}`}>
        {/* Exact center divider line shared identically with Register */}
        <div
          aria-hidden="true"
          className="hidden lg:block absolute inset-y-0 left-1/2 -translate-x-1/2 w-px bg-slate-200 pointer-events-none z-10"
        />
        {/* Left Side: Login Section (centered on mobile, left column on laptop) */}
        <div className="flex items-center justify-center p-4 sm:p-6 lg:p-10">
          <div className="max-w-md w-full">
            <div className="ui-card overflow-hidden">
              {/* Institutional Brand Header */}
              <div className="px-6 pt-7 pb-5 border-b border-slate-200 bg-slate-50/70 text-center lg:text-left">
                {/* Inline logo shown on mobile only; large rotating seal sits on the right on laptop */}
                <Link to="/login" className="inline-block mb-3 lg:hidden">
                  <img
                    src="/Municipality of Malimono Seal.png"
                    alt="Municipality of Malimono Seal"
                    className="w-16 h-16 sm:w-20 sm:h-20 mx-auto object-contain"
                  />
                </Link>
                <p className="text-[11px] font-semibold text-primary-700 uppercase tracking-wider">
                  Municipality of Malimono
                </p>
                <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight mt-0.5">
                  Attendance Monitoring System
                </h1>
                <p className="text-xs text-slate-500 mt-1">
                  Sign in with your municipal employee account
                </p>
              </div>

            <div className="p-6 sm:p-7 space-y-5">
              {error && (
                <AlertBanner type="error" onDismiss={() => setError('')}>
                  {error}
                </AlertBanner>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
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

                <FormField label="Password" htmlFor="password" required>
                  <div className="relative">
                    <Input
                      id="password"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      className="pr-10"
                      placeholder="Enter your password"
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
                      Signing In...
                    </>
                  ) : (
                    'Sign In'
                  )}
                </Button>
              </form>

              <p className="text-center text-xs text-slate-600 pt-1">
                Don&apos;t have an account?{' '}
                <Link
                  to="/register"
                  onClick={goToRegister}
                  className="text-primary-700 hover:text-primary-800 font-semibold hover:underline"
                >
                  Register here
                </Link>
              </p>
            </div>
          </div>

            <p className="mt-4 flex items-center justify-center gap-1.5 text-[11px] text-slate-500">
              <ShieldCheck className="w-3.5 h-3.5 text-primary-600" />
              Official Municipal Employee Portal · Surigao del Norte
            </p>
          </div>
        </div>

        {/* Right Side: Large Slowly Rotating Municipal Seal (laptop/desktop only) */}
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
      </div>
    </div>
  )
}
