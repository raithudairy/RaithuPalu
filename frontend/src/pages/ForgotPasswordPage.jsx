
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, Milk } from 'lucide-react'
import api from '../services/api'

export default function ForgotPasswordPage() {
  const navigate = useNavigate()

  const [step, setStep] = useState('mobile')
  const [mobile, setMobile] = useState('')
  const [code, setCode] = useState('')
  const [resetToken, setResetToken] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const handleRequestOtp = async (event) => {
    event.preventDefault()
    setError('')
    setMessage('')

    if (!/^[6-9]\d{9}$/.test(mobile)) {
      setError('Enter a valid 10-digit Indian mobile number.')
      return
    }

    setLoading(true)

    try {
      const response = await api.post('/auth/forgot-password', {
        mobile,
      })

      setMessage(
        response.data.message ||
        'If an eligible account exists, a reset code has been sent to its verified email.',
      )
      setStep('otp')
    } catch (requestError) {
      setError(
        requestError.response?.data?.message ||
        'Unable to process your request. Please try again.',
      )
    } finally {
      setLoading(false)
    }
  }

  const handleVerifyOtp = async (event) => {
    event.preventDefault()
    setError('')
    setMessage('')

    if (!/^\d{6}$/.test(code)) {
      setError('Enter the valid six-digit OTP.')
      return
    }

    setLoading(true)

    try {
      const response = await api.post('/auth/verify-reset-otp', {
        mobile,
        code,
      })

      if (!response.data?.resetToken) {
        throw new Error('Invalid response from server. Please try again.')
      }

      setResetToken(response.data.resetToken)
      setMessage('OTP verified. You can now create a new password.')
      setStep('password')
    } catch (requestError) {
      setError(
        requestError.response?.data?.message ||
        requestError.message ||
        'Unable to verify OTP. Please try again.',
      )
    } finally {
      setLoading(false)
    }
  }

  const handleResetPassword = async (event) => {
    event.preventDefault()
    setError('')
    setMessage('')

    if (password.length < 8) {
      setError('Password must contain at least 8 characters.')
      return
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }

    setLoading(true)

    try {
      const response = await api.post('/auth/reset-password', {
        mobile,
        resetToken,
        password,
        confirmPassword,
      })

      setMessage(
        response.data.message ||
        'Password reset successfully. Please log in.',
      )
      setStep('complete')
    } catch (requestError) {
      setError(
        requestError.response?.data?.message ||
        'Unable to reset your password. Please try again.',
      )
    } finally {
      setLoading(false)
    }
  }

  const handleBackToLogin = () => {
    navigate('/login', { replace: true })
  }

  return (
    <main className="access-page">
      <div className="access-card">
        <Link to="/" className="brand access-brand">
          <span className="brand-icon">
            <Milk size={25} />
          </span>
          <span className="brand-name">
            Raithu<span>Palu</span>
            <small>FRESHNESS WITH TRUST</small>
          </span>
        </Link>

        <span className="section-eyebrow">ACCOUNT RECOVERY</span>

        <h1>
          {step === 'mobile' && 'Forgot password?'}
          {step === 'otp' && 'Verify your OTP'}
          {step === 'password' && 'Create new password'}
          {step === 'complete' && 'Password updated'}
        </h1>

        <p className="access-description">
          {step === 'mobile' &&
            'Enter your registered mobile number. We will send a reset code to your verified email address if your account is eligible.'}
          {step === 'otp' &&
            `Enter the six-digit reset code sent to the verified email associated with ${mobile}.`}
          {step === 'password' &&
            'Choose a new password for your Raithu Palu account.'}
          {step === 'complete' &&
            'Your password has been changed successfully. You can now log in using your new password.'}
        </p>

        {message && (
          <div className="auth-success" role="status">
            {message}
          </div>
        )}

        {error && (
          <div className="auth-error" role="alert">
            {error}
          </div>
        )}

        {step === 'mobile' && (
          <form className="access-form" onSubmit={handleRequestOtp}>
            <label>
              Mobile number
              <input
                type="tel"
                inputMode="numeric"
                placeholder="Enter your registered mobile number"
                value={mobile}
                onChange={(event) =>
                  setMobile(event.target.value.replace(/\D/g, '').slice(0, 10))
                }
                maxLength={10}
                autoComplete="tel"
                required
              />
            </label>

            <button
              className="button button-primary access-submit"
              type="submit"
              disabled={loading}
            >
              {loading ? 'Please wait...' : 'Send reset code'}
              {!loading && <ArrowRight size={18} />}
            </button>
          </form>
        )}

        {step === 'otp' && (
          <form className="access-form" onSubmit={handleVerifyOtp}>
            <label>
              Six-digit OTP
              <input
                type="text"
                inputMode="numeric"
                placeholder="Enter OTP"
                value={code}
                onChange={(event) =>
                  setCode(event.target.value.replace(/\D/g, '').slice(0, 6))
                }
                maxLength={6}
                autoComplete="one-time-code"
                required
              />
            </label>

            <button
              className="button button-primary access-submit"
              type="submit"
              disabled={loading}
            >
              {loading ? 'Verifying...' : 'Verify OTP'}
              {!loading && <ArrowRight size={18} />}
            </button>

            <button
              className="button button-light"
              type="button"
              disabled={loading}
              onClick={() => {
                setError('')
                setMessage('')
                setStep('mobile')
                setCode('')
              }}
            >
              Change mobile number
            </button>
          </form>
        )}

        {step === 'password' && (
          <form className="access-form" onSubmit={handleResetPassword}>
            <label>
              New password
              <input
                type="password"
                placeholder="Enter new password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="new-password"
                minLength={8}
                required
              />
            </label>

            <label>
              Confirm new password
              <input
                type="password"
                placeholder="Re-enter new password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                autoComplete="new-password"
                minLength={8}
                required
              />
            </label>

            <button
              className="button button-primary access-submit"
              type="submit"
              disabled={loading}
            >
              {loading ? 'Updating password...' : 'Reset password'}
              {!loading && <ArrowRight size={18} />}
            </button>
          </form>
        )}

        {step === 'complete' && (
          <button
            className="button button-primary access-submit"
            type="button"
            onClick={handleBackToLogin}
          >
            Go to Login <ArrowRight size={18} />
          </button>
        )}

        {step !== 'complete' && (
          <div className="access-switch">
            Remembered your password? <Link to="/login">Login</Link>
          </div>
        )}

        <Link to="/" className="back-home">
          ← Back to home
        </Link>
      </div>
    </main>
  )
}
