
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  LoaderCircle,
  Search,
  Users,
  X,
  CheckCircle2,
  UserRound,
  Droplets,
  RefreshCw,
  Save,
  Power,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import api from '../../services/api'
import { useToast } from '../../context/ToastContext'
import './Customers.css'

const PAGE_LIMIT = 10

const quantities = [
  { label: 'Not set', value: '' },
  { label: '0.25 L', value: '0.25' },
  { label: '0.5 L', value: '0.5' },
  { label: '0.75 L', value: '0.75' },
  { label: '1 L', value: '1' },
  { label: '1.25 L', value: '1.25' },
  { label: '1.5 L', value: '1.5' },
  { label: '1.75 L', value: '1.75' },
  { label: '2 L', value: '2' },
]

const formatDate = (value) => {
  if (!value) return '—'

  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'

  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
}

function Customers() {
  const toast = useToast()
  const actionLocks = useRef({
    openDetails: false,
    saveSchedule: false,
    updateStatus: false,
  })
  const [customers, setCustomers] = useState([])
  const [pagination, setPagination] = useState({
    currentPage: 1,
    totalPages: 1,
    totalCustomers: 0,
  })

  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')

  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [selectedCustomer, setSelectedCustomer] = useState(null)
  const [detailsLoading, setDetailsLoading] = useState(false)

  const [schedule, setSchedule] = useState({
    morning: '',
    evening: '',
  })
  const [scheduleSaving, setScheduleSaving] = useState(false)

  const [statusUpdating, setStatusUpdating] = useState(false)
  const [showStatusConfirm, setShowStatusConfirm] = useState(false)

  // Initial loading and automatic loading when filters or page change.
  useEffect(() => {
    let cancelled = false

    const fetchCustomers = async () => {
      try {
        const response = await api.get('/admin/customers', {
          params: {
            search,
            status: statusFilter,
            page,
            limit: PAGE_LIMIT,
          },
        })

        if (!response.data?.success) {
          throw new Error('Unable to retrieve customers.')
        }

        if (cancelled) return

        setError('')
        setCustomers(response.data.customers || [])
        setPagination(response.data.pagination || {
          currentPage: 1,
          totalPages: 1,
          totalCustomers: 0,
        })
      } catch (requestError) {
        if (cancelled) return

        setError(
          requestError.response?.data?.message ||
          requestError.message ||
          'Failed to load customers.',
        )
      } finally {
        if (!cancelled) {
          setLoading(false)
        }
      }
    }

    fetchCustomers()

    return () => {
      cancelled = true
    }
  }, [search, statusFilter, page])

  // Used by manual refresh and after customer updates.
  const loadCustomers = useCallback(async () => {
    setLoading(true)

    try {
      const response = await api.get('/admin/customers', {
        params: {
          search,
          status: statusFilter,
          page,
          limit: PAGE_LIMIT,
        },
      })

      if (!response.data?.success) {
        throw new Error('Unable to retrieve customers.')
      }

      setError('')
      setCustomers(response.data.customers || [])
      setPagination(response.data.pagination || {
        currentPage: 1,
        totalPages: 1,
        totalCustomers: 0,
      })
    } catch (requestError) {
      setError(
        requestError.response?.data?.message ||
        requestError.message ||
        'Failed to load customers.',
      )
    } finally {
      setLoading(false)
    }
  }, [search, statusFilter, page])

  const handleSearch = (event) => {
    event.preventDefault()
    setPage(1)
    setSearch(searchInput.trim())
  }

  const handleStatusFilter = (value) => {
    setStatusFilter(value)
    setPage(1)
  }

  const openCustomerDetails = async (customerId) => {
    if (actionLocks.current.openDetails) return
    actionLocks.current.openDetails = true
    setSelectedCustomer(null)
    setDetailsLoading(true)
    setError('')

    try {
      const response = await api.get(`/admin/customers/${customerId}`)

      if (!response.data?.success || !response.data?.customer) {
        throw new Error('Unable to retrieve customer details.')
      }

      const customer = response.data.customer

      setSelectedCustomer(customer)
      setSchedule({
        morning: customer.milkSchedule?.morning == null
          ? ''
          : String(customer.milkSchedule.morning),
        evening: customer.milkSchedule?.evening == null
          ? ''
          : String(customer.milkSchedule.evening),
      })
    } catch (requestError) {
      setError(
        requestError.response?.data?.message ||
        requestError.message ||
        'Failed to load customer details.',
      )
    } finally {
      actionLocks.current.openDetails = false
      setDetailsLoading(false)
    }
  }

  const closeDetails = () => {
    if (scheduleSaving || statusUpdating) return
    setSelectedCustomer(null)
  }

  const saveSchedule = async () => {
    if (!selectedCustomer || actionLocks.current.saveSchedule || actionLocks.current.updateStatus) return
    actionLocks.current.saveSchedule = true
    setScheduleSaving(true)
    setNotice('')

    try {
      const customerId = selectedCustomer._id || selectedCustomer.id

      const response = await api.patch(
        `/admin/customers/${customerId}/milk-schedule`,
        {
          morning: schedule.morning === '' ? null : Number(schedule.morning),
          evening: schedule.evening === '' ? null : Number(schedule.evening),
        },
      )

      if (!response.data?.success) {
        throw new Error('Unable to update the milk schedule.')
      }

      setSelectedCustomer((previous) => ({
        ...previous,
        milkSchedule: response.data.customer.milkSchedule,
      }))

      setNotice('Milk schedule updated successfully.')
      toast.success('Milk schedule updated successfully.')
      await loadCustomers()
    } catch (requestError) {
      const message = requestError.response?.data?.message || requestError.message || 'Failed to update milk schedule.'
      setNotice(message)
      toast.error(message)
    } finally {
      actionLocks.current.saveSchedule = false
      setScheduleSaving(false)
    }
  }

  const toggleCustomerStatus = () => {
    if (!selectedCustomer || statusUpdating) return
    setShowStatusConfirm(true)
  }

  const confirmCustomerStatusChange = async () => {
    if (!selectedCustomer || statusUpdating || actionLocks.current.updateStatus || actionLocks.current.saveSchedule) return
    actionLocks.current.updateStatus = true

    const nextStatus =
      selectedCustomer.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE'

    setStatusUpdating(true)
    setNotice('')

    try {
      const customerId = selectedCustomer._id || selectedCustomer.id

      const response = await api.patch(
        `/admin/customers/${customerId}/status`,
        { status: nextStatus },
      )

      if (!response.data?.success) {
        throw new Error('Unable to update customer status.')
      }

      setSelectedCustomer((previous) => ({
        ...previous,
        status: response.data.customer.status,
      }))

      setShowStatusConfirm(false)
      setNotice(response.data.message || 'Customer status updated.')
      toast.success(response.data.message || 'Customer status updated.')
      await loadCustomers()
    } catch (requestError) {
      const message = requestError.response?.data?.message || requestError.message || 'Failed to update customer status.'
      setNotice(message)
      toast.error(message)
    } finally {
      actionLocks.current.updateStatus = false
      setStatusUpdating(false)
    }
  }

  const showingFrom = pagination.totalCustomers === 0
    ? 0
    : (page - 1) * PAGE_LIMIT + 1

  const showingTo = Math.min(
    page * PAGE_LIMIT,
    pagination.totalCustomers,
  )

  return (
    <div className="customers-page">
      <header className="customers-topbar">
        <div>
          <Link to="/admin/dashboard" className="customers-back-link">
            <ArrowLeft size={16} />
            Admin Dashboard
          </Link>
          <span className="customers-eyebrow">RAITHU PALU / MANAGEMENT</span>
          <h1>Customer Management</h1>
          <p>Manage customer accounts and regular milk delivery schedules.</p>
        </div>

        <button
          type="button"
          className="customers-refresh"
          onClick={loadCustomers}
          disabled={loading}
        >
          <RefreshCw size={16} className={loading ? 'customers-spin' : ''} />
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </header>

      <main className="customers-content">
        <section className="customers-summary">
          <div className="customers-summary-icon">
            <Users size={23} />
          </div>
          <div>
            <span>Total registered customers</span>
            <strong>{pagination.totalCustomers}</strong>
          </div>
        </section>

        <section className="customers-toolbar">
          <form className="customers-search" onSubmit={handleSearch}>
            <Search size={19} />
            <input
              type="search"
              placeholder="Search by customer name or mobile..."
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
            />
            <button type="submit">Search</button>
          </form>

          <select
            className="customers-filter"
            value={statusFilter}
            onChange={(event) => handleStatusFilter(event.target.value)}
            aria-label="Filter customers by status"
          >
            <option value="">All statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
          </select>
        </section>

        {error && (
          <div className="customers-alert" role="alert">
            <AlertCircle size={19} />
            <span>{error}</span>
            <button type="button" onClick={loadCustomers}>Retry</button>
          </div>
        )}

        <section className="customers-table-card">
          <div className="customers-table-heading">
            <div>
              <h2>Customers</h2>
              <p>Registered customer accounts</p>
            </div>
            <span>{pagination.totalCustomers} customers</span>
          </div>

          {loading ? (
            <div className="customers-state">
              <LoaderCircle size={27} className="customers-spin" />
              <span>Loading customers...</span>
            </div>
          ) : customers.length === 0 ? (
            <div className="customers-state">
              <Users size={30} />
              <strong>No customers found</strong>
              <span>Try changing your search or status filter.</span>
            </div>
          ) : (
            <>
              <div className="customers-table-wrap">
                <table className="customers-table">
                  <thead>
                    <tr>
                      <th>Customer</th>
                      <th>Mobile</th>
                      <th>Morning</th>
                      <th>Evening</th>
                      <th>Status</th>
                      <th>Registered</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {customers.map((customer) => (
                      <tr key={customer._id}>
                        <td>
                          <div className="customers-name-cell">
                            <span className="customers-avatar">
                              {customer.fullName?.charAt(0)?.toUpperCase() || 'C'}
                            </span>
                            <strong>{customer.fullName}</strong>
                          </div>
                        </td>
                        <td>{customer.mobile}</td>
                        <td>
                          {customer.milkSchedule?.morning == null
                            ? '—'
                            : `${customer.milkSchedule.morning} L`}
                        </td>
                        <td>
                          {customer.milkSchedule?.evening == null
                            ? '—'
                            : `${customer.milkSchedule.evening} L`}
                        </td>
                        <td>
                          <span className={`customers-status ${customer.status === 'ACTIVE' ? 'active' : 'inactive'}`}>
                            {customer.status}
                          </span>
                        </td>
                        <td>{formatDate(customer.createdAt)}</td>
                        <td>
                          <button
                            type="button"
                            className="customers-view-button"
                            onClick={() => openCustomerDetails(customer._id)}
                            disabled={detailsLoading}
                          >
                            {detailsLoading
                              ? <LoaderCircle size={16} className="customers-spin" />
                              : <Eye size={16} />}
                            {detailsLoading ? 'Loading…' : 'View'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="customers-pagination">
                <span>
                  Showing {showingFrom}–{showingTo} of {pagination.totalCustomers}
                </span>

                <div>
                  <button
                    type="button"
                    disabled={page <= 1 || loading}
                    onClick={() => setPage((previous) => previous - 1)}
                    aria-label="Previous page"
                  >
                    <ChevronLeft size={18} />
                  </button>
                  <strong>
                    {page} / {Math.max(1, pagination.totalPages)}
                  </strong>
                  <button
                    type="button"
                    disabled={page >= pagination.totalPages || loading}
                    onClick={() => setPage((previous) => previous + 1)}
                    aria-label="Next page"
                  >
                    <ChevronRight size={18} />
                  </button>
                </div>
              </div>
            </>
          )}
        </section>
      </main>

      {(detailsLoading || selectedCustomer) && (
        <div className="customers-modal-backdrop" onClick={closeDetails}>
          <section
            className="customers-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="customer-detail-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="customers-modal-header">
              <div>
                <span>CUSTOMER PROFILE</span>
                <h2 id="customer-detail-title">Customer Details</h2>
              </div>
              <button
                type="button"
                onClick={closeDetails}
                disabled={scheduleSaving || statusUpdating}
                aria-label="Close customer details"
              >
                <X size={21} />
              </button>
            </div>

            {detailsLoading ? (
              <div className="customers-state">
                <LoaderCircle size={27} className="customers-spin" />
                <span>Loading customer details...</span>
              </div>
            ) : selectedCustomer && (
              <div className="customers-modal-body">
                <div className="customers-profile-heading">
                  <span className="customers-profile-avatar">
                    {selectedCustomer.fullName?.charAt(0)?.toUpperCase() || 'C'}
                  </span>
                  <div>
                    <h3>{selectedCustomer.fullName}</h3>
                    <span className={`customers-status ${selectedCustomer.status === 'ACTIVE' ? 'active' : 'inactive'}`}>
                      {selectedCustomer.status}
                    </span>
                  </div>
                </div>

                <div className="customers-detail-grid">
                  <div>
                    <span><UserRound size={15} /> Full name</span>
                    <strong>{selectedCustomer.fullName}</strong>
                  </div>
                  <div>
                    <span>Mobile number</span>
                    <strong>{selectedCustomer.mobile}</strong>
                  </div>
                  <div>
                    <span>Email address</span>
                    <strong>{selectedCustomer.email || 'Not provided'}</strong>
                  </div>
                  <div>
                    <span><Clock size={15} /> Registration date</span>
                    <strong>{formatDate(selectedCustomer.registrationDate)}</strong>
                  </div>
                </div>

                <div className="customers-schedule-section">
                  <div className="customers-schedule-heading">
                    <Droplets size={19} />
                    <div>
                      <h3>Regular milk schedule</h3>
                      <p>Default quantities used for milk entries.</p>
                    </div>
                  </div>

                  <div className="customers-schedule-fields">
                    <label>
                      Morning quantity
                      <select
                        value={schedule.morning}
                        onChange={(event) => setSchedule((previous) => ({
                          ...previous,
                          morning: event.target.value,
                        }))}
                      >
                        {quantities.map((quantity) => (
                          <option key={quantity.value} value={quantity.value}>
                            {quantity.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label>
                      Evening quantity
                      <select
                        value={schedule.evening}
                        onChange={(event) => setSchedule((previous) => ({
                          ...previous,
                          evening: event.target.value,
                        }))}
                      >
                        {quantities.map((quantity) => (
                          <option key={quantity.value} value={quantity.value}>
                            {quantity.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <button
                    type="button"
                    className="customers-save-button"
                    onClick={saveSchedule}
                    disabled={scheduleSaving || statusUpdating}
                  >
                    {scheduleSaving
                      ? <LoaderCircle size={17} className="customers-spin" />
                      : <Save size={17} />}
                    Save milk schedule
                  </button>
                </div>

                {notice && (
                  <div className="customers-notice" role="status">
                    {notice}
                  </div>
                )}

                <div className="customers-account-actions">
                  <div>
                    <strong>Account status</strong>
                    <span>
                      {selectedCustomer.status === 'ACTIVE'
                        ? 'This customer can access their account.'
                        : 'This customer account is inactive.'}
                    </span>
                  </div>

                  <button
                    type="button"
                    className={selectedCustomer.status === 'ACTIVE'
                      ? 'customers-deactivate-button'
                      : 'customers-activate-button'}
                    onClick={toggleCustomerStatus}
                    disabled={statusUpdating || scheduleSaving}
                  >
                    {statusUpdating
                      ? <LoaderCircle size={17} className="customers-spin" />
                      : selectedCustomer.status === 'ACTIVE'
                        ? <Power size={17} />
                        : <CheckCircle2 size={17} />}
                    {selectedCustomer.status === 'ACTIVE'
                      ? 'Deactivate'
                      : 'Activate'}
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {showStatusConfirm && selectedCustomer && (
        <div className="customer-confirm-backdrop">
          <section
            className="customer-confirm-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="customer-confirm-title"
            aria-describedby="customer-confirm-description"
          >
            <div className="customer-confirm-icon">
              <Power size={24} />
            </div>

            <h2 id="customer-confirm-title">
              {selectedCustomer.status === 'ACTIVE'
                ? 'Deactivate customer?'
                : 'Activate customer?'}
            </h2>

            <p id="customer-confirm-description">
              {selectedCustomer.status === 'ACTIVE'
                ? `Are you sure you want to deactivate ${selectedCustomer.fullName}? They will no longer be able to access their account.`
                : `Are you sure you want to activate ${selectedCustomer.fullName}? They will regain access to their account.`}
            </p>

            <div className="customer-confirm-actions">
              <button
                type="button"
                className="customer-confirm-cancel"
                onClick={() => setShowStatusConfirm(false)}
                disabled={statusUpdating}
              >
                Cancel
              </button>

              <button
                type="button"
                className={
                  selectedCustomer.status === 'ACTIVE'
                    ? 'customer-confirm-danger'
                    : 'customer-confirm-success'
                }
                onClick={confirmCustomerStatusChange}
                disabled={statusUpdating}
              >
                {statusUpdating
                  ? <><LoaderCircle size={15} className="customers-spin" /> Please wait...</>
                  : selectedCustomer.status === 'ACTIVE'
                    ? 'Deactivate Account'
                    : 'Activate Account'}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  )
}

export default Customers
