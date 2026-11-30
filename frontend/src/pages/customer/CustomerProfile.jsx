import { useEffect, useRef, useState } from 'react'
import { CalendarDays, LoaderCircle, Save, UserRound, MailCheck, ShieldCheck } from 'lucide-react'
import { useAuth } from '../../context/useAuth.js'
import { useToast } from '../../context/ToastContext'
import api from '../../services/api'
import './CustomerProfile.css'

const dateText = (value) => {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('en-IN', {
    day: '2-digit', month: 'long', year: 'numeric',
  })
}

function CustomerProfile() {
  const { user, updateUser } = useAuth()
  const toast = useToast()
  const [fullName, setFullName] = useState(user?.fullName || '')
  const [email, setEmail] = useState(user?.email || '')
  const [mobile, setMobile] = useState(user?.mobile || '')
  const [createdAt, setCreatedAt] = useState(user?.createdAt || '')
  const [emailVerified, setEmailVerified] = useState(user?.emailVerified === true)
  const [verifiedEmail, setVerifiedEmail] = useState(user?.emailVerified === true ? (user?.email || '') : '')
  const [changingEmail, setChangingEmail] = useState(false)
  const [otp, setOtp] = useState('')
  const [otpSent, setOtpSent] = useState(false)
  const [sendingOtp, setSendingOtp] = useState(false)
  const [verifyingOtp, setVerifyingOtp] = useState(false)
  const [resendSeconds, setResendSeconds] = useState(0)
  const otpLock = useRef(false)
  const verifyLock = useRef(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const saveLock = useRef(false)

  useEffect(() => {
    let active = true
    api.get('/customer/me')
      .then((response) => {
        const profile = response.data?.user || response.data?.data?.user
        if (!profile || !active) return
        setFullName(profile.fullName || '')
        setEmail(profile.email || '')
        setVerifiedEmail(profile.emailVerified === true ? (profile.email || '') : '')
        setChangingEmail(false)
        setMobile(profile.mobile || '')
        setCreatedAt(profile.createdAt || '')
        setEmailVerified(profile.emailVerified === true)
        updateUser(profile)
      })
      .catch((error) => {
        if (active) toast.error(error.response?.data?.message || 'Unable to load your profile.')
      })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [toast, updateUser])

  useEffect(() => {
    if (resendSeconds <= 0) return undefined
    const timer = window.setTimeout(() => setResendSeconds((value) => Math.max(0, value - 1)), 1000)
    return () => window.clearTimeout(timer)
  }, [resendSeconds])

  const handleSendCode = async () => {
    if (otpLock.current || (emailVerified && !changingEmail)) return
    const normalizedEmail = email.trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) || normalizedEmail.length > 254) {
      toast.error('Please enter a valid email address.')
      return
    }
    otpLock.current = true
    setSendingOtp(true)
    try {
      const response = await api.post('/customer/email-verification/send', { email: normalizedEmail })
      setEmail(normalizedEmail)
      setEmailVerified(false)
      setOtp('')
      setOtpSent(true)
      setResendSeconds(60)
      toast.success(response.data?.message || 'Verification code sent to your email.')
    } catch (error) {
      toast.error(error.response?.data?.message || 'Unable to send verification code.')
    } finally {
      otpLock.current = false
      setSendingOtp(false)
    }
  }

  const handleVerifyCode = async () => {
    if (verifyLock.current) return
    const normalizedEmail = email.trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      toast.error('Please enter a valid email address.')
      return
    }
    if (!/^\d{6}$/.test(otp.trim())) {
      toast.error('Enter the six-digit verification code.')
      return
    }
    verifyLock.current = true
    setVerifyingOtp(true)
    try {
      const response = await api.post('/customer/email-verification/verify', {
        email: normalizedEmail,
        code: otp.trim(),
      })
      const updated = response.data?.user
      if (!response.data?.success || !updated) throw new Error('The server returned an invalid verification response.')
      setEmail(updated.email || normalizedEmail)
      setVerifiedEmail(updated.email || normalizedEmail)
      setEmailVerified(true)
      setChangingEmail(false)
      setOtp('')
      setOtpSent(false)
      setResendSeconds(0)
      updateUser(updated)
      toast.success(response.data.message || 'Email address verified successfully.')
    } catch (error) {
      toast.error(error.response?.data?.message || error.message || 'Unable to verify email address.')
    } finally {
      verifyLock.current = false
      setVerifyingOtp(false)
    }
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (saveLock.current) return
    const name = fullName.trim()
    const normalizedEmail = email.trim()
    if (name.length < 2 || name.length > 100) {
      toast.error('Full name must contain 2 to 100 characters.')
      return
    }
    if (normalizedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      toast.error('Enter a valid email address.')
      return
    }
    saveLock.current = true
    setSaving(true)
    try {
      const response = await api.put('/customer/profile', { fullName: name })
      const updated = response.data?.user
      if (!response.data?.success || !updated) throw new Error('The server returned an invalid profile response.')
      setFullName(updated.fullName || '')
      setEmail(updated.email || '')
      setMobile(updated.mobile || mobile)
      setCreatedAt(updated.createdAt || createdAt)
      updateUser(updated)
      toast.success(response.data.message || 'Profile updated successfully.')
    } catch (error) {
      toast.error(error.response?.data?.message || error.message || 'Unable to update your profile.')
    } finally {
      saveLock.current = false
      setSaving(false)
    }
  }

  return (
    <div className="customer-content customer-profile-page">
      <div className="customer-page-heading">
        <div><span>RAITHU PALU CUSTOMER ACCOUNT</span><h1>My Profile</h1><p>View and update your personal information.</p></div>
      </div>
      {loading ? <div className="customer-profile-loading"><LoaderCircle className="customer-spin"/> Loading profile…</div> : (
        <section className="customer-card customer-profile-card">
          <div className="customer-card-heading"><div><h2><UserRound size={18}/> Personal information</h2><p>Keep your account details up to date.</p></div></div>
          <form className="customer-profile-form" onSubmit={handleSubmit}>
            <label>Full name<input type="text" value={fullName} onChange={(event) => setFullName(event.target.value)} minLength={2} maxLength={100} autoComplete="name" required/></label>
            <label>Mobile number<input type="tel" value={mobile} readOnly aria-readonly="true"/><small>Mobile number cannot be changed here.</small></label>
            <div className="customer-profile-email-field">
              <label htmlFor="customer-profile-email">Email address</label>
              <input
                id="customer-profile-email"
                type="email"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value)
                  setOtpSent(false)
                  setOtp('')
                  setResendSeconds(0)
                }}
                maxLength={254}
                autoComplete="email"
                placeholder="Enter your email address"
                disabled={emailVerified && !changingEmail}
              />
              {emailVerified && !changingEmail ? (
                <div className="customer-email-verified-row">
                  <small className="customer-email-verified"><ShieldCheck size={14}/> Verified email address</small>
                  <button
                    className="customer-email-change"
                    type="button"
                    onClick={() => {
                      setChangingEmail(true)
                      setEmailVerified(false)
                      setOtpSent(false)
                      setOtp('')
                      setResendSeconds(0)
                    }}
                  >Change email</button>
                </div>
              ) : (
                <>
                  <small>{changingEmail ? 'Verify the new address before it replaces your current verified email.' : 'Email updates are enabled after verification.'}</small>
                  <button
                    className="customer-email-send-code"
                    type="button"
                    onClick={handleSendCode}
                    disabled={sendingOtp || resendSeconds > 0}
                  >
                    {sendingOtp ? <><LoaderCircle className="customer-spin" size={15}/> Sending…</> : otpSent && resendSeconds > 0 ? `Resend code in ${resendSeconds}s` : <><MailCheck size={15}/> {otpSent ? 'Resend verification code' : 'Send verification code'}</>}
                  </button>
                  {changingEmail && (
                    <button
                      className="customer-email-cancel-change"
                      type="button"
                      onClick={() => {
                        setEmail(verifiedEmail)
                        setEmailVerified(Boolean(verifiedEmail))
                        setChangingEmail(false)
                        setOtpSent(false)
                        setOtp('')
                        setResendSeconds(0)
                      }}
                      disabled={sendingOtp || verifyingOtp}
                    >Cancel email change</button>
                  )}
                  {otpSent && (
                    <div className="customer-email-otp">
                      <label htmlFor="customer-email-otp">Six-digit verification code</label>
                      <input
                        id="customer-email-otp"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        value={otp}
                        onChange={(event) => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="Enter 6-digit code"
                      />
                      <button
                        className="customer-email-verify"
                        type="button"
                        onClick={handleVerifyCode}
                        disabled={verifyingOtp || otp.length !== 6}
                      >
                        {verifyingOtp ? <><LoaderCircle className="customer-spin" size={15}/> Verifying…</> : 'Verify email'}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
            {changingEmail && <small className="customer-email-save-hint">Verify the new email address or cancel the email change before saving profile changes.</small>}          <div className="customer-profile-joined"><CalendarDays size={17}/><span>Customer since</span><strong>{dateText(createdAt)}</strong></div>
            <button className="customer-profile-save" type="submit" disabled={saving || changingEmail || otpSent}><Save size={16}/>{saving ? <><LoaderCircle className="customer-spin"/> Saving…</> : 'Save changes'}</button>
          </form>
        </section>
      )}
    </div>
  )
}

export default CustomerProfile
