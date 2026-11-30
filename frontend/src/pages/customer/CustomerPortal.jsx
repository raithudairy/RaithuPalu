import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import {
  LayoutDashboard, Droplets, FileText, CreditCard, Wallet,
  LogOut, Menu, X, RefreshCw, LoaderCircle, AlertCircle,
  CheckCircle2, Printer, Download, ChevronLeft, ChevronRight, Milk, UserRound,
} from 'lucide-react'
import { useAuth } from '../../context/useAuth.js'
import { useToast } from '../../context/ToastContext'
import { SkeletonCard } from '../../components/Skeleton'
import api from '../../services/api'
import './CustomerPortal.css'
import NotificationBell from '../../components/NotificationBell'

const money = (value) => new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', maximumFractionDigits: 2,
}).format(Number(value || 0))

const dateText = (value) => {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric',
  })
}

const monthText = (month, year) => new Date(Number(year), Number(month) - 1, 1)
  .toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })

function CustomerLayout() {
  const { user, logout } = useAuth()
  const [menuOpen, setMenuOpen] = useState(false)
  const closeMenu = () => setMenuOpen(false)

  useEffect(() => {
    if (!menuOpen) return undefined

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') closeMenu()
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [menuOpen])

  const links = [
    ['/customer/dashboard', 'Overview', LayoutDashboard],
    ['/customer/milk-history', 'Milk History', Droplets],
    ['/customer/bills', 'My Bills', FileText],
    ['/customer/payments', 'Payments', CreditCard],
    ['/customer/credit', 'My Credit', Wallet],
    ['/customer/profile', 'Profile', UserRound],
  ]

  return (
    <div className="customer-layout">
      <aside
        id="customer-navigation"
        className={`customer-sidebar ${menuOpen ? 'open' : ''}`}
        aria-label="Customer navigation"
      >
        <div className="customer-brand">
          <span><Milk size={24}/></span>
          <div><strong>Raithu Palu</strong><small>CUSTOMER PORTAL</small></div>
          <button
            className="customer-close"
            type="button"
            aria-label="Close navigation"
            onClick={closeMenu}
          ><X/></button>
        </div>
        <p className="customer-nav-label">MY ACCOUNT</p>
        <nav>
          {links.map(([to, label, Icon]) => (
            <NavLink key={to} to={to} end={to === '/customer/dashboard'}
              className={({ isActive }) => `customer-nav-link ${isActive ? 'active' : ''}`}
              onClick={closeMenu}>
              <Icon size={18}/>{label}
            </NavLink>
          ))}
        </nav>
        <div className="customer-sidebar-bottom">
          <div className="customer-user">
            <span>{user?.fullName?.charAt(0)?.toUpperCase() || 'C'}</span>
            <div><strong>{user?.fullName || 'Customer'}</strong><small>{user?.mobile || ''}</small></div>
          </div>
          <button onClick={() => { logout(); window.location.assign('/') }}>
            <LogOut size={17}/> Sign out
          </button>
        </div>
      </aside>
      {menuOpen && (
        <button
          className="customer-overlay"
          type="button"
          onClick={closeMenu}
          aria-label="Close navigation overlay"
        />
      )}
      <main className="customer-main">
        <div className="customer-notification-toolbar"><NotificationBell /></div>
        <header className="customer-mobile-header">
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label="Open menu"
            aria-controls="customer-navigation"
            aria-expanded={menuOpen}
          ><Menu/></button>
          <strong>Raithu Palu</strong>
          <Link to="/customer/dashboard">My Account</Link>
        </header>
        <Outlet/>
      </main>
    </div>
  )
}

function CustomerPage() {
  const toast = useToast()
  const location = useLocation()
  const { user } = useAuth()
  const [data, setData] = useState(null)
  const [rows, setRows] = useState([])
  const [summary, setSummary] = useState(null)
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 })
  const [page, setPage] = useState(1)
  const [selectedMonth, setSelectedMonth] = useState(() => {
    const now = new Date()
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  })
  const [registrationDate, setRegistrationDate] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const pdfDownloadLock = useRef(false)
  const [downloadingPdf, setDownloadingPdf] = useState('')

  const path = location.pathname
  const titles = {
    '/customer/dashboard': 'My Overview',
    '/customer/milk-history': 'Milk History',
    '/customer/bills': 'My Bills',
    '/customer/payments': 'Payment History',
    '/customer/credit': 'My Credit',
  }
  const title = titles[path] || 'My Account'

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    setData(null)
    setRows([])
    setSummary(null)
    try {
      if (path === '/customer/dashboard') {
        const response = await api.get('/customer/dashboard')
        setData(response.data?.data || {})
      } else if (path === '/customer/milk-history') {
        const params = { page, limit: 15, month: selectedMonth }
        const response = await api.get('/customer/milk-entries', { params })
        setRegistrationDate(response.data?.data?.registrationDate || '')
        setRows(response.data?.data?.entries || [])
        setSummary(response.data?.data?.summary || {})
        setPagination(response.data?.data?.pagination || { page: 1, totalPages: 1, total: 0 })
      } else if (path === '/customer/bills') {
        const response = await api.get('/customer/bills', { params: { page, limit: 10 } })
        setRows(response.data?.data?.bills || [])
        setPagination(response.data?.data?.pagination || { page: 1, totalPages: 1, total: 0 })
      } else if (path === '/customer/payments') {
        const response = await api.get('/customer/payments', { params: { page, limit: 10 } })
        setRows(response.data?.data?.payments || [])
        setPagination(response.data?.data?.pagination || { page: 1, totalPages: 1, total: 0 })
      } else if (path === '/customer/credit') {
        const [balance, transactions] = await Promise.all([
          api.get('/customer/credit'),
          api.get('/customer/credit/transactions', { params: { page, limit: 15 } }),
        ])
        setData(balance.data?.data || {})
        setRows(transactions.data?.data?.transactions || [])
        setPagination(transactions.data?.data?.pagination || { page: 1, totalPages: 1, total: 0 })
      }
    } catch (requestError) {
      const message = requestError.response?.data?.message || 'Unable to load this section. Please try again.'
      setError(message)
      toast.error(message)
    } finally {
      setLoading(false)
    }
  }, [path, page, selectedMonth])

  useEffect(() => { setPage(1) }, [path])
  useEffect(() => { load() }, [load])

  const downloadPdf = async (url, filename) => {
    if (pdfDownloadLock.current) return
    pdfDownloadLock.current = true
    setDownloadingPdf(filename)
    setError('')
    setNotice('')
    try {
      const response = await api.get(url, { responseType: 'blob' })
      const blobUrl = window.URL.createObjectURL(
        new Blob([response.data], { type: 'application/pdf' })
      )
      const link = document.createElement('a')
      link.href = blobUrl
      link.download = filename
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.URL.revokeObjectURL(blobUrl)
      setNotice('PDF downloaded successfully.')
      toast.success('PDF downloaded successfully.')
    } catch (requestError) {
      let message = 'Unable to download this PDF. Please try again.'
      const payload = requestError.response?.data
      if (payload instanceof Blob) {
        try {
          const parsed = JSON.parse(await payload.text())
          message = parsed.message || message
        } catch {
          // Keep the generic error message.
        }
      } else if (requestError.response?.data?.message) {
        message = requestError.response.data.message
      }
      setError(message)
      toast.error(message)
    } finally {
      pdfDownloadLock.current = false
      setDownloadingPdf('')
    }
  }

  const printPage = () => window.print()
  const changePage = (next) => setPage(Math.max(1, next))

  return (
    <div className="customer-content">
      <div className="customer-page-heading">
        <div><span>RAITHU PALU CUSTOMER ACCOUNT</span><h1>{title}</h1>
          <p>Hello {user?.fullName || 'Customer'}, here is your account information.</p>
        </div>
        <button className="customer-refresh" onClick={load} disabled={loading}>
          <RefreshCw size={16} className={loading ? 'customer-spin' : ''}/> {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      {error && <div className="customer-alert error"><AlertCircle size={17}/>{error}</div>}
      {notice && <div className="customer-alert success"><CheckCircle2 size={17}/>{notice}</div>}

      {loading ? <div className="customer-loading" aria-label="Loading your account"><SkeletonCard/><SkeletonCard/><SkeletonCard/></div> : (
        <>
          {path === '/customer/dashboard' && (
            <>
              <section className="customer-stat-grid">
                <article><span className="stat-symbol blue"><Droplets/></span><small>Milk delivered today</small><strong>{Number(data?.milk?.today?.totalQuantity || 0).toFixed(2)} L</strong><em>{data?.milk?.today?.entryCount || 0} entries</em></article>
                <article><span className="stat-symbol green"><Milk/></span><small>Milk this month</small><strong>{Number(data?.milk?.currentMonth?.totalQuantity || 0).toFixed(2)} L</strong><em>{money(data?.milk?.currentMonth?.totalAmount)} value</em></article>
                <article><span className="stat-symbol amber"><FileText/></span><small>Outstanding balance</small><strong>{money(data?.bills?.totalOutstanding)}</strong><em>{data?.bills?.outstandingCount || 0} unpaid bills</em></article>
                <article><span className="stat-symbol purple"><Wallet/></span><small>Available credit</small><strong>{money(data?.credit?.availableCredit)}</strong><em>Account balance</em></article>
              </section>
              <section className="customer-card">
                <div className="customer-card-heading"><div><h2>Current month bill</h2><p>Current billing period summary</p></div><Link to="/customer/bills">View all bills</Link></div>
                {data?.bills?.currentMonth ? (
                  <div className="current-bill-grid">
                    <div><small>Milk charges</small><strong>{money(data.bills.currentMonth.milkCharges)}</strong></div>
                    <div><small>Opening balance</small><strong>{money(data.bills.currentMonth.openingBalance)}</strong></div>
                    <div><small>Statement total</small><strong>{money(data.bills.currentMonth.statementTotalDue)}</strong></div>
                    <div><small>Current bill balance</small><strong>{money(data.bills.currentMonth.balanceDue)}</strong></div>
                  </div>
                ) : <p className="customer-empty">No bill has been generated for the current month yet.</p>}
              </section>
              <section className="customer-card">
                <div className="customer-card-heading"><div><h2>Recent bills</h2><p>Your latest billing statements</p></div><Link to="/customer/bills">All bills</Link></div>
                <div className="customer-table-wrap"><table><thead><tr><th>Billing period</th><th>Period amount</th><th>Statement total</th><th>Balance due</th><th>Status</th><th>PDF</th></tr></thead><tbody>
                  {(data?.bills?.recent || []).map((bill) => <tr key={bill._id}><td>{monthText(bill.billingMonth,bill.billingYear)}</td><td>{money(bill.periodAmountDue)}</td><td>{money(bill.statementTotalDue)}</td><td>{money(bill.balanceDue)}</td><td><span className={`customer-status ${bill.status?.toLowerCase()}`}>{bill.status?.replaceAll('_',' ')}</span></td></tr>)}
                  {!data?.bills?.recent?.length && <tr><td colSpan="5" className="customer-empty">No bills available.</td></tr>}
                </tbody></table></div>
              </section>
              <section className="customer-card">
                <div className="customer-card-heading"><div><h2>Recent payments</h2><p>Your latest payment records</p></div><Link to="/customer/payments">All payments</Link></div>
                <div className="customer-table-wrap"><table><thead><tr><th>Date</th><th>Method</th><th>Amount</th><th>Status</th></tr></thead><tbody>
                  {(data?.recentPayments || []).map((payment, i) => <tr key={payment._id || i}><td>{dateText(payment.paymentDate)}</td><td>{payment.paymentMethod?.replaceAll('_',' ')}</td><td>{money(payment.amountReceived)}</td><td>{payment.status}</td></tr>)}
                  {!data?.recentPayments?.length && <tr><td colSpan="4" className="customer-empty">No payments available.</td></tr>}
                </tbody></table></div>
              </section>
            </>
          )}

          {path === '/customer/milk-history' && (
            <section className="customer-card">
              <div className="customer-card-heading"><div><h2>Delivery records</h2><p>Your recorded morning and evening milk entries</p></div></div>
              <div className="customer-filters">
                <label>Billing month
                  <select value={selectedMonth} onChange={e => {setSelectedMonth(e.target.value);setPage(1)}}>
                    {(() => {
                      const now = new Date()
                      const current = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
                      const start = registrationDate ? new Date(registrationDate) : now
                      const startYear = start.getFullYear()
                      const startMonth = start.getMonth() + 1
                      const [currentYear, currentMonth] = current.split('-').map(Number)
                      const options = []
                      for (let year = currentYear, month = currentMonth; year > startYear || (year === startYear && month >= startMonth);) {
                        const value = `${year}-${String(month).padStart(2, '0')}`
                        options.push(<option key={value} value={value}>{new Date(year, month - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</option>)
                        month -= 1
                        if (month === 0) { month = 12; year -= 1 }
                      }
                      return options
                    })()}
                  </select>
                </label>
              </div>
              <div className="customer-stat-strip"><span>Total quantity <strong>{Number(summary?.totalQuantity || 0).toFixed(2)} L</strong></span><span>Total value <strong>{money(summary?.totalAmount)}</strong></span><span>Entries <strong>{summary?.entryCount || 0}</strong></span></div>
              <div className="customer-table-wrap"><table><thead><tr><th>Date</th><th>Session</th><th>Quantity</th><th>Rate / Litre</th><th>Amount</th></tr></thead><tbody>
                {rows.map(entry => <tr key={entry._id}><td>{dateText(entry.deliveryDate)}</td><td>{entry.session}</td><td>{entry.quantity} L</td><td>{money(entry.pricePerLitre)}</td><td>{money(entry.amount)}</td></tr>)}
                {!rows.length && <tr><td colSpan="5" className="customer-empty">No milk entries found for this period.</td></tr>}
              </tbody></table></div>
              <Pagination page={pagination.page || page} pages={pagination.totalPages || 1} onChange={changePage}/>
            </section>
          )}

          {path === '/customer/bills' && (
            <section className="customer-card">
              <div className="customer-card-heading"><div><h2>Monthly statements</h2><p>Monthly milk charges, carried-forward balance and payment status</p></div><button className="customer-print" onClick={printPage}><Printer size={16}/> Print</button></div>
              <div className="customer-table-wrap"><table><thead><tr><th>Billing period</th><th>Milk charges</th><th>Opening balance</th><th>Statement total</th><th>Paid</th><th>Balance due</th><th>Status</th></tr></thead><tbody>
                {rows.map(bill => <tr key={bill._id}><td>{monthText(bill.billingMonth,bill.billingYear)}</td><td>{money(bill.milkCharges)}</td><td>{money(bill.openingBalance)}</td><td>{money(bill.statementTotalDue)}</td><td>{money(bill.totalPaid + bill.creditApplied)}</td><td>{money(bill.balanceDue)}</td><td><span className={`customer-status ${bill.status?.toLowerCase()}`}>{bill.status?.replaceAll('_',' ')}</span></td><td><button className="customer-download" onClick={() => downloadPdf(`/customer/bills/${bill._id}/pdf`, `Raithu-Palu-Bill-${bill.billingYear}-${String(bill.billingMonth).padStart(2, '0')}.pdf`)} disabled={Boolean(downloadingPdf)}>
                      {downloadingPdf === `Raithu-Palu-Bill-${bill.billingYear}-${String(bill.billingMonth).padStart(2, '0')}.pdf` ? <LoaderCircle size={15} className="customer-spin"/> : <Download size={15}/>}
                      {downloadingPdf === `Raithu-Palu-Bill-${bill.billingYear}-${String(bill.billingMonth).padStart(2, '0')}.pdf` ? 'Downloading…' : 'Download'}
                    </button></td></tr>)}
                {!rows.length && <tr><td colSpan="8" className="customer-empty">No bills generated yet.</td></tr>}
              </tbody></table></div>
              <Pagination page={pagination.page || page} pages={pagination.totalPages || 1} onChange={changePage}/>
              <p className="customer-footnote">Opening balance reflects current outstanding balances from earlier bills. Use Download to save a PDF statement.</p>
            </section>
          )}

          {path === '/customer/payments' && (
            <section className="customer-card">
              <div className="customer-card-heading"><div><h2>Payment records</h2><p>Payments recorded against your account</p></div><button className="customer-print" onClick={printPage}><Printer size={16}/> Print</button></div>
              <div className="customer-table-wrap"><table><thead><tr><th>Date</th><th>Method</th><th>Receipt reference</th><th>Amount</th><th>Unallocated credit</th><th>Status</th><th>Receipt</th></tr></thead><tbody>
                {rows.map(payment => <tr key={payment._id}><td>{dateText(payment.paymentDate)}</td><td>{payment.paymentMethod?.replaceAll('_',' ')}</td><td>{payment.receiptReference || '—'}</td><td>{money(payment.amountReceived)}</td><td>{money(payment.unallocatedAmount)}</td><td><span className={`customer-status ${payment.status?.toLowerCase()}`}>{payment.status}</span></td><td><button className="customer-download" onClick={() => downloadPdf(`/customer/payments/${payment._id}/receipt`, `Raithu-Palu-Receipt-${String(payment._id).slice(-8)}.pdf`)} disabled={Boolean(downloadingPdf)}>
                      {downloadingPdf === `Raithu-Palu-Receipt-${String(payment._id).slice(-8)}.pdf` ? <LoaderCircle size={15} className="customer-spin"/> : <Download size={15}/>}
                      {downloadingPdf === `Raithu-Palu-Receipt-${String(payment._id).slice(-8)}.pdf` ? 'Downloading…' : 'Receipt PDF'}
                    </button></td></tr>)}
                {!rows.length && <tr><td colSpan="7" className="customer-empty">No payments recorded yet.</td></tr>}
              </tbody></table></div>
              <Pagination page={pagination.page || page} pages={pagination.totalPages || 1} onChange={changePage}/>
            </section>
          )}

          {path === '/customer/credit' && (
            <>
              <section className="customer-credit-balance"><span><Wallet size={22}/></span><div><small>Available account credit</small><strong>{money(data?.availableCredit)}</strong><p>Credit is applied by the dairy administrator to outstanding bills.</p></div></section>
              <section className="customer-card">
                <div className="customer-card-heading"><div><h2>Credit transactions</h2><p>Credits received and amounts applied to bills</p></div></div>
                <div className="customer-table-wrap"><table><thead><tr><th>Date</th><th>Transaction</th><th>Description</th><th>Amount</th></tr></thead><tbody>
                  {rows.map(tx => <tr key={tx._id}><td>{dateText(tx.transactionDate)}</td><td>{tx.source?.replaceAll('_',' ')}</td><td>{tx.description || '—'}</td><td className={tx.type === 'CREDIT' ? 'credit-positive' : 'credit-negative'}>{tx.type === 'CREDIT' ? '+' : '−'}{money(tx.amount)}</td></tr>)}
                  {!rows.length && <tr><td colSpan="4" className="customer-empty">No credit transactions found.</td></tr>}
                </tbody></table></div>
                <Pagination page={pagination.page || page} pages={pagination.totalPages || 1} onChange={changePage}/>
              </section>
            </>
          )}
        </>
      )}
    </div>
  )
}

function Pagination({ page, pages, onChange }) {
  return <div className="customer-pagination"><span>Page {page} of {Math.max(1,pages)}</span><div>
    <button disabled={page <= 1} onClick={() => onChange(page - 1)}><ChevronLeft size={16}/> Previous</button>
    <button disabled={page >= pages} onClick={() => onChange(page + 1)}>Next <ChevronRight size={16}/></button>
  </div></div>
}

export { CustomerLayout, CustomerPage }


// STEP 6B NAVIGATION ACCESSIBILITY
