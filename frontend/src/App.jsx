import { useState } from 'react'
import {
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Droplets,
  HeartHandshake,
  Leaf,
  Menu,
  Milk,
  ShieldCheck,
  Sprout,
  Truck,
  Wallet,
  X,
} from 'lucide-react'
import {
  BrowserRouter,
  Link,
  Navigate,
  Route,
  Routes,
  useNavigate,
} from 'react-router-dom'

import { AuthProvider } from './context/AuthContext.jsx'
import ThemeToggle from './components/ThemeToggle'
import { ThemeProvider } from './context/ThemeContext'
import { ToastProvider } from './context/ToastContext'
import { useAuth } from './context/useAuth.js'
import ProtectedRoute from './components/ProtectedRoute'
import AdminDashboard from './pages/AdminDashboard'
import Customers from './pages/admin/Customers'
import MilkEntries from './pages/admin/MilkEntries'
import Bills from './pages/admin/Bills'
import Payments from './pages/admin/Payments'
import AdminLayout from './layouts/AdminLayout'
import { CustomerLayout, CustomerPage } from './pages/customer/CustomerPortal'
import CustomerProfile from './pages/customer/CustomerProfile'

import './App.css'
import './Auth.css'

const features = [
  {
    icon: ClipboardList,
    title: 'Daily milk tracking',
    description:
      'Keep a clear record of morning and evening milk deliveries and quantities.',
  },
  {
    icon: Wallet,
    title: 'Transparent billing',
    description:
      'View monthly milk bills, payment history and outstanding balances.',
  },
  {
    icon: Droplets,
    title: 'Milk quality and choice',
    description:
      'Manage cow milk and buffalo milk information in one place.',
  },
  {
    icon: ShieldCheck,
    title: 'Reliable records',
    description:
      'Maintain organized customer records and track important account activity.',
  },
  {
    icon: Truck,
    title: 'Dairy management',
    description:
      'Help administrators manage customers, deliveries, payments and operations.',
  },
  {
    icon: HeartHandshake,
    title: 'Customer support',
    description:
      'Give customers a simple way to access their account and get assistance.',
  },
]

function getDashboardPath(role) {
  return role === 'ADMIN' ? '/admin/dashboard' : '/customer/dashboard'
}

function Header() {
  const [menuOpen, setMenuOpen] = useState(false)
  const { user, isAuthenticated, logout } = useAuth()

  const closeMenu = () => setMenuOpen(false)

  return (
    <header className="site-header">
      <div className="container nav-container">
        <Link to="/" className="brand" onClick={closeMenu}>
          <span className="brand-icon">
            <Milk size={25} strokeWidth={2.2} />
          </span>
          <span className="brand-name">
            Raithu<span>Palu</span>
            <small>FRESHNESS WITH TRUST</small>
          </span>
        </Link>

        <button
          className="mobile-menu-button"
          type="button"
          aria-label={menuOpen ? 'Close menu' : 'Open menu'}
          onClick={() => setMenuOpen(!menuOpen)}
        >
          {menuOpen ? <X size={24} /> : <Menu size={24} />}
        </button>

        <nav className={`main-nav ${menuOpen ? 'nav-open' : ''}`}>
          <a href="/#home" onClick={closeMenu}>Home</a>
          <a href="/#features" onClick={closeMenu}>Features</a>
          <a href="/#about" onClick={closeMenu}>About</a>

          {isAuthenticated ? (
            <>
              <Link to={getDashboardPath(user.role)} onClick={closeMenu}>
                Dashboard
              </Link>
              <button
                type="button"
                className="nav-logout"
                onClick={() => {
                  logout()
                  closeMenu()
                }}
              >
                Logout
              </button>
            </>
          ) : (
            <>
              <Link to="/login" className="nav-login" onClick={closeMenu}>
                Login
              </Link>
              <Link
                to="/register"
                className="button button-primary nav-cta"
                onClick={closeMenu}
              >
                Get Started <ArrowRight size={17} />
              </Link>
            </>
          )}
        </nav>
      </div>
    </header>
  )
}

function LandingPage() {
  return (
    <>
      <Header />

      <main>
        <section className="hero-section" id="home">
          <div className="container hero-grid">
            <div className="hero-content">
              <div className="eyebrow">
                <Sprout size={16} />
                FARM FRESH. LOCALLY DELIVERED.
              </div>

              <h1>
                Fresh milk.
                <br />
                <span>Honest farming.</span>
                <br />
                Simple management.
              </h1>

              <p className="hero-description">
                Bringing dairy farmers and customers closer through
                transparent milk delivery, simple billing and reliable
                dairy management.
              </p>

              <div className="hero-actions">
                <Link to="/register" className="button button-primary">
                  Get Started <ArrowRight size={18} />
                </Link>
                <a href="#features" className="button button-secondary">
                  Explore Features
                </a>
              </div>

              <div className="hero-trust">
                <div className="trust-item">
                  <CheckCircle2 size={17} />
                  Transparent records
                </div>
                <div className="trust-item">
                  <CheckCircle2 size={17} />
                  Easy bill tracking
                </div>
              </div>
            </div>

            <div className="hero-visual">
              <div className="visual-glow" />
              <div className="hero-image-card">
                <div className="hero-image-top">
                  <span className="fresh-tag">
                    <Leaf size={14} /> FARM FRESH
                  </span>
                  <span className="fresh-dot" />
                </div>

                <div className="milk-illustration">
                  <div className="sun-circle" />
                  <div className="milk-can">
                    <div className="milk-can-lid" />
                    <div className="milk-can-neck" />
                    <div className="milk-can-body">
                      <Milk size={57} strokeWidth={1.4} />
                      <span>FRESH</span>
                    </div>
                  </div>
                  <div className="grass grass-left" />
                  <div className="grass grass-right" />
                </div>

                <div className="visual-caption">
                  <div>
                    <span className="caption-label">OUR PROMISE</span>
                    <h3>Quality you can trust.</h3>
                  </div>
                  <span className="caption-icon">
                    <HeartHandshake size={24} />
                  </span>
                </div>
              </div>

              <div className="floating-card floating-card-top">
                <span className="floating-icon">
                  <Droplets size={19} />
                </span>
                <div>
                  <strong>Daily milk records</strong>
                  <small>Simple and organized</small>
                </div>
              </div>

              <div className="floating-card floating-card-bottom">
                <span className="floating-icon green-icon">
                  <Wallet size={19} />
                </span>
                <div>
                  <strong>Clear monthly bills</strong>
                  <small>Know what you pay</small>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="benefits-strip">
          <div className="container benefits-grid">
            <div className="benefit">
              <span><Milk size={22} /></span>
              <div>
                <strong>Fresh dairy</strong>
                <small>Milk and dairy products</small>
              </div>
            </div>
            <div className="benefit">
              <span><ClipboardList size={22} /></span>
              <div>
                <strong>Daily records</strong>
                <small>Organized delivery tracking</small>
              </div>
            </div>
            <div className="benefit">
              <span><Wallet size={22} /></span>
              <div>
                <strong>Clear payments</strong>
                <small>Understand your bills</small>
              </div>
            </div>
            <div className="benefit">
              <span><ShieldCheck size={22} /></span>
              <div>
                <strong>Trusted service</strong>
                <small>Account-based access</small>
              </div>
            </div>
          </div>
        </section>

        <section className="features-section section-padding" id="features">
          <div className="container">
            <div className="section-heading">
              <span className="section-eyebrow">WHAT WE OFFER</span>
              <h2>Everything your dairy needs, in one place.</h2>
              <p>
                A straightforward platform designed to simplify everyday
                dairy operations for customers and administrators.
              </p>
            </div>

            <div className="features-grid">
              {features.map((feature) => {
                const Icon = feature.icon

                return (
                  <article className="feature-card" key={feature.title}>
                    <span className="feature-icon">
                      <Icon size={25} />
                    </span>
                    <h3>{feature.title}</h3>
                    <p>{feature.description}</p>
                  </article>
                )
              })}
            </div>
          </div>
        </section>

        <section className="about-section section-padding" id="about">
          <div className="container about-grid">
            <div className="about-mark">
              <div className="about-circle">
                <Sprout size={72} strokeWidth={1.3} />
              </div>
              <span>GROWING WITH OUR FARMERS</span>
            </div>

            <div className="about-content">
              <span className="section-eyebrow">ABOUT RAITHU PALU</span>
              <h2>Supporting farmers. Serving customers.</h2>
              <p>
                Raithu Palu is a dairy management platform built to make
                daily milk delivery and account management easier. It
                connects customers and dairy administrators through
                organized records and transparent billing.
              </p>
              <ul>
                <li><CheckCircle2 size={18} /> Simple customer accounts</li>
                <li><CheckCircle2 size={18} /> Organized delivery records</li>
                <li><CheckCircle2 size={18} /> Clear monthly billing</li>
              </ul>
              <Link to="/register" className="button button-primary">
                Join Raithu Palu <ArrowRight size={18} />
              </Link>
            </div>
          </div>
        </section>

        <section className="cta-section">
          <div className="container cta-content">
            <div>
              <span className="section-eyebrow">GET STARTED TODAY</span>
              <h2>Make dairy management simpler.</h2>
              <p>Create your customer account and access your dairy records.</p>
            </div>
            <Link to="/register" className="button button-light">
              Create Account <ArrowRight size={18} />
            </Link>
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <div className="container footer-content">
          <Link to="/" className="brand footer-brand">
            <span className="brand-icon">
              <Milk size={24} />
            </span>
            <span className="brand-name">
              Raithu<span>Palu</span>
              <small>FRESHNESS WITH TRUST</small>
            </span>
          </Link>

          <p>Freshness with trust. Built for better dairy management.</p>
          <span className="copyright">
            © {new Date().getFullYear()} Raithu Palu. All rights reserved.
          </span>
        </div>
      </footer>
    </>
  )
}

function AccessPage({ mode }) {
  const isRegister = mode === 'register'
  const navigate = useNavigate()
  const { user, login, register } = useAuth()

  const [fullName, setFullName] = useState('')
  const [mobile, setMobile] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  if (user) {
    return <Navigate to={getDashboardPath(user.role)} replace />
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    setError('')

    const normalizedMobile = mobile.trim()

    if (!/^[6-9]\d{9}$/.test(normalizedMobile)) {
      setError('Enter a valid 10-digit Indian mobile number.')
      return
    }

    if (isRegister && fullName.trim().length < 2) {
      setError('Enter your full name (at least 2 characters).')
      return
    }

    if (password.length < 8) {
      setError('Password must contain at least 8 characters.')
      return
    }

    if (isRegister && password !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }

    setLoading(true)

    try {
      const authenticatedUser = isRegister
        ? await register({
            fullName: fullName.trim(),
            mobile: normalizedMobile,
            password,
            confirmPassword,
          })
        : await login({
            mobile: normalizedMobile,
            password,
          })

      navigate(getDashboardPath(authenticatedUser.role), {
        replace: true,
      })
    } catch (requestError) {
      setError(
        requestError.response?.data?.message ||
        requestError.message ||
        'Unable to connect to the server. Please try again.',
      )
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="access-page">
      <div className="access-card">
        <Link to="/" className="brand access-brand">
          <span className="brand-icon"><Milk size={25} /></span>
          <span className="brand-name">
            Raithu<span>Palu</span>
            <small>FRESHNESS WITH TRUST</small>
          </span>
        </Link>

        <span className="section-eyebrow">
          {isRegister ? 'CREATE YOUR ACCOUNT' : 'WELCOME BACK'}
        </span>

        <h1>{isRegister ? 'Join Raithu Palu' : 'Login to your account'}</h1>

        <p className="access-description">
          {isRegister
            ? 'Create your customer account to access your dairy records.'
            : 'Enter your registered mobile number and password.'}
        </p>

        <form className="access-form" onSubmit={handleSubmit}>
          {isRegister && (
            <label>
              Full name
              <input
                type="text"
                placeholder="Enter your full name"
                value={fullName}
                onChange={(event) => setFullName(event.target.value)}
                maxLength={100}
                autoComplete="name"
                required
              />
            </label>
          )}

          <label>
            Mobile number
            <input
              type="tel"
              inputMode="numeric"
              placeholder="Enter your mobile number"
              value={mobile}
              onChange={(event) =>
                setMobile(event.target.value.replace(/\D/g, '').slice(0, 10))
              }
              maxLength={10}
              autoComplete="tel"
              required
            />
          </label>

          <label>
            Password
            <input
              type="password"
              placeholder="Enter your password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete={isRegister ? 'new-password' : 'current-password'}
              required
            />
          </label>

          {isRegister && (
            <label>
              Confirm password
              <input
                type="password"
                placeholder="Re-enter your password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                autoComplete="new-password"
                required
              />
            </label>
          )}

          {error && (
            <div className="auth-error" role="alert">
              {error}
            </div>
          )}

          <button
            className="button button-primary access-submit"
            type="submit"
            disabled={loading}
          >
            {loading
              ? 'Please wait...'
              : isRegister
                ? 'Create Account'
                : 'Login'}
            {!loading && <ArrowRight size={18} />}
          </button>
        </form>

        <div className="access-switch">
          {isRegister ? 'Already have an account?' : "Don't have an account?"}
          {' '}
          <Link to={isRegister ? '/login' : '/register'}>
            {isRegister ? 'Login' : 'Register'}
          </Link>
        </div>

        <Link to="/" className="back-home">← Back to home</Link>
      </div>
    </main>
  )
}

function DashboardPage({ role }) {
  const { user, logout } = useAuth()

  const isAdmin = role === 'ADMIN'

  return (
    <main className="dashboard-placeholder">
      <div className="dashboard-placeholder-card">
        <span className="brand-icon"><Milk size={26} /></span>
        <span className="section-eyebrow">
          {isAdmin ? 'ADMIN PORTAL' : 'CUSTOMER PORTAL'}
        </span>
        <h1>Welcome, {user.fullName}</h1>
        <p>
          Your {isAdmin ? 'admin' : 'customer'} account is authenticated.
          The dashboard interface will be built in the next milestone.
        </p>
        <div className="dashboard-user-info">
          <span>Mobile</span>
          <strong>{user.mobile}</strong>
          <span>Account role</span>
          <strong>{user.role}</strong>
          <span>Account status</span>
          <strong>{user.status}</strong>
        </div>
        <button
          type="button"
          className="button button-primary"
          onClick={() => {
            logout()
            window.location.assign('/')
          }}
        >
          Logout
        </button>
      </div>
    </main>
  )
}

function NotFoundPage() {
  return (
    <main className="not-found">
      <h1>Page not found</h1>
      <p>The page you're looking for doesn't exist.</p>
      <Link to="/" className="button button-primary">Back to home</Link>
    </main>
  )
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/login" element={<AccessPage mode="login" />} />
      <Route path="/register" element={<AccessPage mode="register" />} />

      {/* Admin protected routes */}
      <Route element={<ProtectedRoute allowedRoles={['ADMIN']} />}>
        <Route
          path="/admin/dashboard"
          element={<AdminDashboard />}
        />
        <Route element={<AdminLayout />}>
          <Route
            path="/admin/customers"
            element={<Customers />}
          />
          <Route
            path="/admin/milk-entries"
            element={<MilkEntries />}
          />
          <Route
            path="/admin/bills"
            element={<Bills />}
          />
          <Route
            path="/admin/payments"
            element={<Payments />}
          />
        </Route>
      </Route>

      {/* Customer protected routes */}
      <Route element={<ProtectedRoute allowedRoles={['CUSTOMER']} />}>
        <Route element={<CustomerLayout />}>
          <Route path="/customer/dashboard" element={<CustomerPage />} />
          <Route path="/customer/milk-history" element={<CustomerPage />} />
          <Route path="/customer/bills" element={<CustomerPage />} />
          <Route path="/customer/payments" element={<CustomerPage />} />
          <Route path="/customer/credit" element={<CustomerPage />} />
          <Route path="/customer/profile" element={<CustomerProfile />} />
        </Route>
      </Route>

      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  )
}

function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <BrowserRouter>
          <AuthProvider>
            <ThemeToggle />
            <AppRoutes />
          </AuthProvider>
        </BrowserRouter>
      </ToastProvider>
    </ThemeProvider>
  )
}

export default App