
import { useCallback, useEffect, useRef, useState } from 'react'
import {
    Activity,
    AlertCircle,
    ArrowDownRight,
    Banknote,
    CheckCircle2,
    Clock,
    Droplets,
    FileText,
    LayoutDashboard,
    LogOut,
    Menu,
    Milk,
    RefreshCw,
    ShieldCheck,
    Users,
    Wallet,
    X,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import api from '../services/api'
import { useToast } from '../context/ToastContext'
import { SkeletonCard } from '../components/Skeleton'
import { useAuth } from '../context/useAuth.js'
import '../layouts/AdminLayout.css'
import './AdminDashboard.css'

const currency = (value = 0) =>
    new Intl.NumberFormat('en-IN', {
        style: 'currency',
        currency: 'INR',
        maximumFractionDigits: 2,
    }).format(Number(value) || 0)

const number = (value = 0) =>
    new Intl.NumberFormat('en-IN', {
        maximumFractionDigits: 2,
    }).format(Number(value) || 0)

const dateTime = (value) => {
    if (!value) return '—'

    const date = new Date(value)
    if (Number.isNaN(date.getTime())) return '—'

    return date.toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    })
}

function SummaryCard({ title, value, subtitle, icon: Icon, tone }) {
    return (
        <article className="admin-summary-card">
            <div className={`admin-summary-icon ${tone}`}>
                <Icon size={22} />
            </div>
            <div className="admin-summary-copy">
                <span>{title}</span>
                <strong>{value}</strong>
                <small>{subtitle}</small>
            </div>
        </article>
    )
}

function SectionTitle({ title, subtitle, icon: Icon }) {
    return (
        <div className="admin-section-title">
            <div className="admin-section-title-icon">
                <Icon size={19} />
            </div>
            <div>
                <h2>{title}</h2>
                <p>{subtitle}</p>
            </div>
        </div>
    )
}

function AdminDashboard() {
    const toast = useToast()
    const { user, logout } = useAuth()
    const [dashboard, setDashboard] = useState(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState('')
    const [sidebarOpen, setSidebarOpen] = useState(false)
    const dashboardRequestLock = useRef(false)

    const loadDashboard = useCallback(async () => {
        if (dashboardRequestLock.current) return
        dashboardRequestLock.current = true

        try {
            const response = await api.get('/admin/dashboard')

            if (!response.data?.success || !response.data?.data) {
                throw new Error('The server returned an unexpected dashboard response.')
            }

            setDashboard(response.data.data)
            setError('')
        } catch (requestError) {
            const message = requestError.response?.data?.message ||
                requestError.message ||
                'Unable to load the admin dashboard.'
            setError(message)
            toast.error(message)
        } finally {
            dashboardRequestLock.current = false
            setLoading(false)
        }
    }, [toast])

    const handleRefresh = () => {
        if (dashboardRequestLock.current) return
        setLoading(true)
        setError('')
        loadDashboard()
    }

    useEffect(() => {
        loadDashboard()
    }, [loadDashboard])

    const customers = dashboard?.customers
    const todayMilk = dashboard?.milk?.today
    const monthlyMilk = dashboard?.milk?.currentMonth
    const payments = dashboard?.payments
    const bills = dashboard?.bills
    const recentPayments = dashboard?.recentPayments || []
    const billCounts = bills?.countsByStatus

    const handleLogout = () => {
        logout()
        window.location.assign('/')
    }

    return (
        <div className="admin-layout admin-dashboard-page">
            <aside className={`admin-sidebar ${sidebarOpen ? 'open' : ''}`}>
                <div className="admin-sidebar-brand">
                    <span className="admin-brand-icon"><Milk size={25} /></span>
                    <span>
                        <strong>Raithu Palu</strong>
                        <small>ADMIN PANEL</small>
                    </span>
                    <button
                        className="admin-mobile-close"
                        type="button"
                        aria-label="Close navigation"
                        onClick={() => setSidebarOpen(false)}
                    >
                        <X size={20} />
                    </button>
                </div>

                <div className="admin-nav-label">WORKSPACE</div>
                <nav className="admin-sidebar-nav">
                    <Link
                        to="/admin/dashboard"
                        className="admin-nav-item active"
                        onClick={() => setSidebarOpen(false)}
                    >
                        <LayoutDashboard size={19} />
                        Overview
                    </Link>
                    <Link
                        to="/admin/customers"
                        className="admin-nav-item"
                        onClick={() => setSidebarOpen(false)}
                    >
                        <Users size={19} />
                        Customers
                    </Link>
                    <Link
                        to="/admin/milk-entries"
                        className="admin-nav-item"
                        onClick={() => setSidebarOpen(false)}
                    >
                        <Droplets size={19} />
                        Milk Entries
                    </Link>
                    <Link
                        to="/admin/bills"
                        className="admin-nav-item"
                        onClick={() => setSidebarOpen(false)}
                    >
                        <FileText size={19} />
                        Bills
                    </Link>
                    <Link
                        to="/admin/payments"
                        className="admin-nav-item"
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
                    onClick={() => setSidebarOpen(false)}
                />
            )}

            <main className="admin-main">
                <header className="admin-topbar">
                    <button
                        className="admin-mobile-menu"
                        type="button"
                        aria-label="Open navigation"
                        onClick={() => setSidebarOpen(true)}
                    >
                        <Menu size={22} />
                    </button>

                    <div>
                        <span className="admin-topbar-label">RAITHU PALU / OVERVIEW</span>
                        <h1>Admin Dashboard</h1>
                    </div>

                    <div className="admin-topbar-right">
                        <div className="admin-live-indicator">
                            <span />
                            Connected
                        </div>
                        <button
                            type="button"
                            className="admin-refresh-button"
                            onClick={handleRefresh}
                            disabled={loading}
                        >
                            <RefreshCw size={16} className={loading ? 'spinning' : ''} />
                            <span>{loading ? 'Refreshing…' : 'Refresh'}</span>
                        </button>
                    </div>
                </header>

                <div className="admin-content">
                    <section className="admin-welcome">
                        <div>
                            <span className="admin-welcome-eyebrow">BUSINESS OVERVIEW</span>
                            <h2>Welcome back, {user?.fullName?.split(' ')[0] || 'Admin'}.</h2>
                            <p>Here is the latest summary of your dairy operations.</p>
                        </div>
                        <div className="admin-welcome-date">
                            <Clock size={16} />
                            {new Date().toLocaleDateString('en-IN', {
                                weekday: 'long',
                                day: '2-digit',
                                month: 'long',
                                year: 'numeric',
                            })}
                        </div>
                    </section>

                    {error && (
                        <section className="admin-error-panel" role="alert">
                            <AlertCircle size={21} />
                            <div>
                                <strong>Dashboard data could not be loaded</strong>
                                <p>{error}</p>
                            </div>
                            <button type="button" onClick={handleRefresh} disabled={loading}>
                                {loading ? 'Refreshing…' : 'Try again'}
                            </button>
                        </section>
                    )}

                    {loading && !dashboard ? (
                        <section className="admin-summary-grid" aria-label="Loading dashboard">

                            {Array.from({ length: 4 }, (_, index) => (

                                <SkeletonCard key={index} />

                            ))}

                        </section>
                    ) : dashboard ? (
                        <>
                            <section className="admin-summary-grid">
                                <SummaryCard
                                    title="Total customers"
                                    value={number(customers?.total)}
                                    subtitle={`${number(customers?.active)} active customers`}
                                    icon={Users}
                                    tone="blue"
                                />
                                <SummaryCard
                                    title="Today's milk"
                                    value={`${number(todayMilk?.totalQuantity)} L`}
                                    subtitle={`${number(todayMilk?.entryCount)} delivery entries`}
                                    icon={Droplets}
                                    tone="green"
                                />
                                <SummaryCard
                                    title="Monthly collection"
                                    value={currency(payments?.currentMonthCollected)}
                                    subtitle={`${number(payments?.currentMonthPaymentCount)} payments this month`}
                                    icon={Banknote}
                                    tone="purple"
                                />
                                <SummaryCard
                                    title="Outstanding balance"
                                    value={currency(bills?.totalOutstanding)}
                                    subtitle={`${number(bills?.outstandingCount)} outstanding bills`}
                                    icon={Wallet}
                                    tone="orange"
                                />
                            </section>

                            <section className="admin-data-grid">
                                <article className="admin-panel admin-milk-panel">
                                    <SectionTitle
                                        title="Milk overview"
                                        subtitle="Recorded delivery quantities"
                                        icon={Milk}
                                    />

                                    <div className="admin-milk-comparison">
                                        <div className="admin-milk-stat">
                                            <span>Today's quantity</span>
                                            <strong>{number(todayMilk?.totalQuantity)} L</strong>
                                            <small>{number(todayMilk?.entryCount)} entries</small>
                                        </div>
                                        <div className="admin-milk-stat">
                                            <span>This month's quantity</span>
                                            <strong>{number(monthlyMilk?.totalQuantity)} L</strong>
                                            <small>{number(monthlyMilk?.entryCount)} entries</small>
                                        </div>
                                    </div>

                                    <div className="admin-milk-revenue">
                                        <div>
                                            <span>Today's recorded amount</span>
                                            <strong>{currency(todayMilk?.totalAmount)}</strong>
                                        </div>
                                        <div>
                                            <span>This month's recorded amount</span>
                                            <strong>{currency(monthlyMilk?.totalAmount)}</strong>
                                        </div>
                                    </div>
                                </article>

                                <article className="admin-panel admin-bill-panel">
                                    <SectionTitle
                                        title="Bill status"
                                        subtitle="Current status across generated bills"
                                        icon={FileText}
                                    />

                                    <div className="admin-bill-total">
                                        <strong>{number(
                                            (billCounts?.paid || 0) +
                                            (billCounts?.partiallyPaid || 0) +
                                            (billCounts?.unpaid || 0),
                                        )}</strong>
                                        <span>Total bills</span>
                                    </div>

                                    <div className="admin-bill-status-list">
                                        <div>
                                            <span><CheckCircle2 size={16} /> Paid</span>
                                            <strong>{number(billCounts?.paid)}</strong>
                                        </div>
                                        <div>
                                            <span><ArrowDownRight size={16} /> Partially paid</span>
                                            <strong>{number(billCounts?.partiallyPaid)}</strong>
                                        </div>
                                        <div>
                                            <span><AlertCircle size={16} /> Unpaid</span>
                                            <strong>{number(billCounts?.unpaid)}</strong>
                                        </div>
                                    </div>
                                </article>
                            </section>

                            <section className="admin-panel admin-payments-panel">
                                <div className="admin-payments-heading">
                                    <SectionTitle
                                        title="Recent payments"
                                        subtitle="Latest five recorded payment transactions"
                                        icon={Activity}
                                    />
                                    <span className="admin-record-count">
                                        {recentPayments.length} records
                                    </span>
                                </div>

                                {recentPayments.length === 0 ? (
                                    <div className="admin-empty-state">
                                        <Wallet size={27} />
                                        <strong>No payment records yet</strong>
                                        <span>Recent payments will appear here.</span>
                                    </div>
                                ) : (
                                    <div className="admin-table-wrap">
                                        <table className="admin-payments-table">
                                            <thead>
                                                <tr>
                                                    <th>Customer</th>
                                                    <th>Payment date</th>
                                                    <th>Method</th>
                                                    <th>Amount</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {recentPayments.map((payment) => (
                                                    <tr key={payment._id}>
                                                        <td>
                                                            <div className="admin-payment-customer">
                                                                <span className="admin-payment-avatar">
                                                                    {payment.customer?.fullName
                                                                        ?.charAt(0)?.toUpperCase() || 'C'}
                                                                </span>
                                                                <div>
                                                                    <strong>
                                                                        {payment.customer?.fullName || 'Unknown customer'}
                                                                    </strong>
                                                                    <small>{payment.customer?.mobile || '—'}</small>
                                                                </div>
                                                            </div>
                                                        </td>
                                                        <td>{dateTime(payment.paymentDate)}</td>
                                                        <td>
                                                            <span className="admin-method-badge">
                                                                {payment.method || '—'}
                                                            </span>
                                                        </td>
                                                        <td className="admin-payment-amount">
                                                            {currency(payment.amountReceived)}
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </section>

                            <div className="admin-dashboard-footnote">
                                <ShieldCheck size={15} />
                                Dashboard information is retrieved from the Raithu Palu API.
                                Values reflect the backend's current reporting date ranges.
                            </div>
                        </>
                    ) : (
                        !error && (
                            <div className="admin-empty-state">
                                <AlertCircle size={25} />
                                <strong>No dashboard data available</strong>
                                <span>Refresh the page to try again.</span>
                            </div>
                        )
                    )}
                </div>
            </main>
        </div>
    )
}

export default AdminDashboard
