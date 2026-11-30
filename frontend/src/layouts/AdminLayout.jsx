
import { useEffect, useState } from 'react'
import {
  LayoutDashboard,
  LogOut,
  Menu,
  Milk,
  Users,
  Droplets,
  FileText,
  Wallet,
  X,
} from 'lucide-react'
import { Link, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../context/useAuth.js'
import '../pages/AdminDashboard.css'
import './AdminLayout.css'
import NotificationBell from '../components/NotificationBell'

function AdminLayout() {
  const { user, logout } = useAuth()
  const location = useLocation()
  const [sidebarOpen, setSidebarOpen] = useState(false)

  const handleLogout = () => {
    logout()
    window.location.assign('/')
  }

  const isActive = (path) => location.pathname === path

  const closeSidebar = () => setSidebarOpen(false)

  useEffect(() => {
    if (!sidebarOpen) return undefined

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') closeSidebar()
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [sidebarOpen])

  return (
    <div className="admin-layout">
      <aside
        id="admin-navigation"
        className={`admin-sidebar ${sidebarOpen ? 'open' : ''}`}
        aria-label="Admin navigation"
      >
        <div className="admin-sidebar-brand">
          <span className="admin-brand-icon">
            <Milk size={25} />
          </span>

          <span>
            <strong>Raithu Palu</strong>
            <small>ADMIN PANEL</small>
          </span>

          <button
            className="admin-mobile-close"
            type="button"
            aria-label="Close navigation"
            onClick={closeSidebar}
          >
            <X size={20} />
          </button>
        </div>

        <div className="admin-nav-label">WORKSPACE</div>

        <nav className="admin-sidebar-nav">
          <Link
            to="/admin/dashboard"
            className={`admin-nav-item ${isActive('/admin/dashboard') ? 'active' : ''}`}
            onClick={closeSidebar}
          >
            <LayoutDashboard size={19} />
            Overview
          </Link>

          <Link
            to="/admin/customers"
            className={`admin-nav-item ${isActive('/admin/customers') ? 'active' : ''}`}
            onClick={closeSidebar}
          >
            <Users size={19} />
            Customers
          </Link>

          <Link
            to="/admin/milk-entries"
            className={`admin-nav-item ${isActive('/admin/milk-entries') ? 'active' : ''}`}
            onClick={closeSidebar}
          >
            <Droplets size={19} />
            Milk Entries
          </Link>

          <Link
            to="/admin/bills"
            className={`admin-nav-item ${isActive('/admin/bills') ? 'active' : ''}`}
            onClick={closeSidebar}
          >
            <FileText size={19} />
            Bills
          </Link>

          <Link
            to="/admin/payments"
            className={`admin-nav-item ${isActive('/admin/payments') ? 'active' : ''}`}
            onClick={closeSidebar}
          >
            <Wallet size={19} />
            Payments
          </Link>
        </nav>

        <div className="admin-sidebar-bottom">
          <div className="admin-sidebar-user">
            <div className="admin-avatar">
              {user?.fullName?.charAt(0)?.toUpperCase() || 'A'}
            </div>

            <div className="admin-sidebar-user-copy">
              <strong>{user?.fullName || 'Administrator'}</strong>
              <small>Administrator</small>
            </div>
          </div>

          <button
            className="admin-logout-button"
            type="button"
            onClick={handleLogout}
          >
            <LogOut size={18} />
            Sign out
          </button>
        </div>
      </aside>

      {sidebarOpen && (
        <button
          className="admin-sidebar-overlay"
          type="button"
          aria-label="Close navigation overlay"
          onClick={closeSidebar}
        />
      )}

      <main className="admin-main admin-shared-main">
        <div className="admin-notification-toolbar"><NotificationBell /></div>
        <div className="admin-shared-mobile-bar">
          <button
            className="admin-mobile-menu"
            type="button"
            aria-label="Open navigation"
            aria-controls="admin-navigation"
            aria-expanded={sidebarOpen}
            onClick={() => setSidebarOpen(true)}
          >
            <Menu size={22} />
          </button>

          <strong>Raithu Palu Admin</strong>
        </div>

        <Outlet />
      </main>
    </div>
  )
}

export default AdminLayout


// STEP 6B NAVIGATION ACCESSIBILITY
