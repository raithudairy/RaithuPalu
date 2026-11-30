import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  CalendarDays,
  Download,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileText,
  LoaderCircle,
  Filter,
  Plus,
  RefreshCw,
  X,
} from 'lucide-react'
import api from '../../services/api'
import { useToast } from '../../context/ToastContext'
import './Bills.css'

const PAGE_LIMIT = 10

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

const currency = (value = 0) => new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 2,
}).format(Number(value) || 0)

const monthLabel = (month, year) =>
  `${MONTHS[(Number(month) || 1) - 1]} ${year}`

const dateLabel = (value) => {
  if (!value) return '—'

  const date = new Date(value)

  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
}

const errorMessage = (error, fallback) =>
  error?.response?.data?.message || error?.message || fallback

const customerId = (customer) => customer?._id || customer?.id || ''

function StatusBadge({ status }) {
  const labels = {
    PAID: 'Paid',
    UNPAID: 'Unpaid',
    PARTIALLY_PAID: 'Partially paid',
  }

  return (
    <span className={`bills-status bills-status-${String(status || '').toLowerCase()}`}>
      {labels[status] || status || 'Unknown'}
    </span>
  )
}

function Bills() {
  const toast = useToast()
  const now = useMemo(() => new Date(), [])

  const [bills, setBills] = useState([])
  const [customers, setCustomers] = useState([])
  const [pagination, setPagination] = useState({
    page: 1,
    total: 0,
    totalPages: 1,
  })

  const [filters, setFilters] = useState({
    billingMonth: '',
    billingYear: '',
    status: '',
    customerId: '',
  })

  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [customersLoading, setCustomersLoading] = useState(true)
  const [customersError, setCustomersError] = useState('')
  const [error, setError] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)

  const [selectedBill, setSelectedBill] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState('')

  const [showGenerate, setShowGenerate] = useState(false)

  const [generateForm, setGenerateForm] = useState({
    customerId: '',
    billingMonth: String(now.getMonth() + 1),
    billingYear: String(now.getFullYear()),
  })

  const [generating, setGenerating] = useState(false)
  const generationLock = useRef(false)
  const [generateError, setGenerateError] = useState('')
  const [notice, setNotice] = useState('')

  const years = useMemo(() => {
    const currentYear = now.getFullYear()

    return Array.from(
      { length: Math.max(1, currentYear - 2020 + 1) },
      (_, index) => currentYear - index,
    )
  }, [now])

  // Load bills.
  useEffect(() => {
    let active = true

    async function load() {
      setLoading(true)
      setError('')

      try {
        const params = {
          page,
          limit: PAGE_LIMIT,
        }

        Object.entries(filters).forEach(([key, value]) => {
          if (value !== '') {
            params[key] = value
          }
        })

        const response = await api.get('/admin/bills', { params })

        if (!active) return

        const payload = response.data?.data || {}

        setBills(Array.isArray(payload.bills) ? payload.bills : [])

        setPagination(
          payload.pagination || {
            page,
            total: 0,
            totalPages: 1,
          },
        )
      } catch (requestError) {
        if (!active) return

        setError(errorMessage(requestError, 'Unable to load bills.'))
        setBills([])
      } finally {
        if (active) {
          setLoading(false)
        }
      }
    }

    load()

    return () => {
      active = false
    }
  }, [filters, page, refreshKey])

  // Load all customers using the actual Admin Customers API response.
  useEffect(() => {
    let active = true

    async function loadCustomers() {
      setCustomersLoading(true)
      setCustomersError('')

      try {
        const first = await api.get('/admin/customers', {
          params: {
            page: 1,
            limit: 100,
          },
        })

        if (!active) return

        // Actual response: { success, customers, pagination }
        let allCustomers = Array.isArray(first.data?.customers)
          ? first.data.customers
          : []

        const totalPages = Math.max(
          1,
          Number(first.data?.pagination?.totalPages) || 1,
        )

        // Fetch remaining pages if there are more than 100 customers.
        for (let current = 2; current <= totalPages; current += 1) {
          const next = await api.get('/admin/customers', {
            params: {
              page: current,
              limit: 100,
            },
          })

          if (!active) return

          const nextCustomers = next.data?.customers

          if (Array.isArray(nextCustomers)) {
            allCustomers = allCustomers.concat(nextCustomers)
          }
        }

        if (!active) return

        setCustomers(allCustomers)

        if (allCustomers.length === 0) {
          setCustomersError(
            'No customers were returned. Check whether customer accounts exist.',
          )
        }
      } catch (requestError) {
        if (!active) return

        setCustomers([])
        setCustomersError(
          errorMessage(requestError, 'Unable to load customers.'),
        )
      } finally {
        if (active) {
          setCustomersLoading(false)
        }
      }
    }

    loadCustomers()

    return () => {
      active = false
    }
  }, [])

  async function downloadBillPdf(bill) {
    setError('')
    setNotice('')
    try {
      const response = await api.get(`/admin/bills/${bill._id}/pdf`, {
        responseType: 'blob',
      })
      const blobUrl = window.URL.createObjectURL(
        new Blob([response.data], { type: 'application/pdf' })
      )
      const link = document.createElement('a')
      link.href = blobUrl
      link.download = `Raithu-Palu-Bill-${bill.billingYear}-${String(bill.billingMonth).padStart(2, '0')}.pdf`
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.URL.revokeObjectURL(blobUrl)
      setNotice('Bill PDF downloaded successfully.')
      toast.success('Bill PDF downloaded successfully.')
    } catch (requestError) {
      let message = errorMessage(requestError, 'Unable to download bill PDF.')
      if (requestError.response?.data instanceof Blob) {
        try {
          const payload = JSON.parse(await requestError.response.data.text())
          message = payload.message || message
        } catch {
          // Keep the fallback error message.
        }
      }
      setError(message)
      toast.error(message)
    }
  }

  // Load individual bill details.
  async function openBill(billId) {
    setSelectedBill(null)
    setDetailError('')
    setDetailLoading(true)

    try {
      const response = await api.get(`/admin/bills/${billId}`)

      const bill = response.data?.data?.bill || null

      setSelectedBill(bill)

      if (!bill) {
        setDetailError(
          'Bill details were not returned by the server.',
        )
      }
    } catch (requestError) {
      setDetailError(
        errorMessage(requestError, 'Unable to load bill details.'),
      )
    } finally {
      setDetailLoading(false)
    }
  }

  function updateFilter(key, value) {
    setPage(1)

    setFilters((previous) => ({
      ...previous,
      [key]: value,
    }))
  }

  // Generate monthly bill.
  async function generateBill(event) {
    event.preventDefault()
    setGenerateError('')

    if (!generateForm.customerId) {
      setGenerateError('Select a customer.')
      return
    }

    const month = Number(generateForm.billingMonth)
    const year = Number(generateForm.billingYear)

    if (generationLock.current) return
    generationLock.current = true
    setGenerating(true)

    try {
      const response = await api.post('/admin/bills/generate', {
        customerId: generateForm.customerId,
        billingMonth: month,
        billingYear: year,
      })

      setNotice(
        response.data?.message || 'Monthly bill generated successfully.',
      )
      toast.success(response.data?.message || 'Monthly bill generated successfully.')

      setShowGenerate(false)
      setPage(1)

      setFilters((previous) => ({
        ...previous,
        billingMonth: String(month),
        billingYear: String(year),
        customerId: generateForm.customerId,
      }))

      setRefreshKey((value) => value + 1)
    } catch (requestError) {
      setGenerateError(
        errorMessage(requestError, 'Unable to generate the bill.'),
      )
      toast.error(errorMessage(requestError, 'Unable to generate the bill.'))
    } finally {
      generationLock.current = false
      setGenerating(false)
    }
  }

  const totalPages = Math.max(
    1,
    Number(pagination.totalPages) || 1,
  )

  return (
    <section className="bills-page">
      <header className="bills-header">
        <div>
          <p className="bills-eyebrow">BILLING MANAGEMENT</p>
          <h1>Monthly Bills</h1>
          <p className="bills-subtitle">
            Generate monthly statements and review customer balances.
          </p>
        </div>

        <div className="bills-header-actions">
          <button
            className="bills-button bills-button-secondary"
            type="button"
            onClick={() => setRefreshKey((value) => value + 1)}
          >
            <RefreshCw size={17} />
            Refresh
          </button>

          <button
            className="bills-button bills-button-primary"
            type="button"
            onClick={() => {
              setGenerateError('')
              setShowGenerate(true)
            }}
          >
            <Plus size={18} />
            Generate bill
          </button>
        </div>
      </header>

      {notice && (
        <div className="bills-notice">
          <CheckCircle2 size={18} />
          {notice}

          <button
            type="button"
            onClick={() => setNotice('')}
            aria-label="Dismiss"
          >
            <X size={16} />
          </button>
        </div>
      )}

      <div className="bills-filter-card">
        <div className="bills-filter-heading">
          <Filter size={17} />
          <strong>Filter bills</strong>
        </div>

        <div className="bills-filters">
          <label>
            <span>Customer</span>

            <select
              value={filters.customerId}
              onChange={(event) =>
                updateFilter('customerId', event.target.value)
              }
            >
              <option value="">All customers</option>

              {customers.map((customer) => (
                <option
                  key={customerId(customer)}
                  value={customerId(customer)}
                >
                  {customer.fullName} · {customer.mobile}
                </option>
              ))}
            </select>
          </label>

          <label>
            <span>Month</span>

            <select
              value={filters.billingMonth}
              onChange={(event) =>
                updateFilter('billingMonth', event.target.value)
              }
            >
              <option value="">All months</option>

              {MONTHS.map((month, index) => (
                <option key={month} value={index + 1}>
                  {month}
                </option>
              ))}
            </select>
          </label>

          <label>
            <span>Year</span>

            <select
              value={filters.billingYear}
              onChange={(event) =>
                updateFilter('billingYear', event.target.value)
              }
            >
              <option value="">All years</option>

              {years.map((year) => (
                <option key={year} value={year}>
                  {year}
                </option>
              ))}
            </select>
          </label>

          <label>
            <span>Status</span>

            <select
              value={filters.status}
              onChange={(event) =>
                updateFilter('status', event.target.value)
              }
            >
              <option value="">All statuses</option>
              <option value="UNPAID">Unpaid</option>
              <option value="PARTIALLY_PAID">Partially paid</option>
              <option value="PAID">Paid</option>
            </select>
          </label>

          <button
            className="bills-clear-button"
            type="button"
            onClick={() => {
              setFilters({
                billingMonth: '',
                billingYear: '',
                status: '',
                customerId: '',
              })
              setPage(1)
            }}
          >
            Clear filters
          </button>
        </div>
      </div>

      <div className="bills-table-card">
        <div className="bills-table-topline">
          <div>
            <h2>Bill records</h2>
            <p>{Number(pagination.total) || 0} total bills</p>
          </div>

          <span className="bills-page-indicator">
            Page {page} of {totalPages}
          </span>
        </div>

        {loading ? (
          <div className="bills-state">
            <RefreshCw className="bills-spin" size={24} />
            <span>Loading bills…</span>
          </div>
        ) : error ? (
          <div className="bills-state bills-state-error">
            <AlertCircle size={24} />
            <span>{error}</span>

            <button
              className="bills-button bills-button-secondary"
              type="button"
              onClick={() => setRefreshKey((value) => value + 1)}
            >
              Try again
            </button>
          </div>
        ) : bills.length === 0 ? (
          <div className="bills-state">
            <FileText size={30} />
            <strong>No bills found</strong>
            <span>
              Try changing the filters or generate a bill for the selected customer and month.
            </span>
          </div>
        ) : (
          <>
            <div className="bills-table-wrap">
              <table className="bills-table">
                <thead>
                  <tr>
                    <th>Customer</th>
                    <th>Billing period</th>
                    <th>Bill amount</th>
                    <th>Paid</th>
                    <th>Balance due</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>

                <tbody>
                  {bills.map((bill) => (
                    <tr key={bill._id}>
                      <td>
                        <strong>
                          {bill.customer?.fullName || 'Unknown customer'}
                        </strong>
                        <small>{bill.customer?.mobile || '—'}</small>
                      </td>

                      <td>
                        {monthLabel(bill.billingMonth, bill.billingYear)}
                      </td>

                      <td>
                        {currency(bill.periodAmountDue ?? bill.milkCharges)}
                      </td>

                      <td>{currency(bill.totalPaid)}</td>

                      <td
                        className={
                          Number(bill.balanceDue) > 0
                            ? 'bills-balance-due'
                            : ''
                        }
                      >
                        {currency(bill.balanceDue)}
                      </td>

                      <td>
                        <StatusBadge status={bill.status} />
                      </td>

                      <td>
                        <div className="bills-row-actions">
                          <button
                            className="bills-view-button"
                            type="button"
                            onClick={() => openBill(bill._id)}
                          >
                            <Eye size={16} />
                            View
                          </button>
                          <button
                            className="bills-download-button"
                            type="button"
                            onClick={() => downloadBillPdf(bill)}
                            title="Download monthly bill PDF"
                          >
                            <Download size={16} />
                            PDF
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <footer className="bills-pagination">
              <span>
                Showing {bills.length} of {pagination.total || bills.length} bills
              </span>

              <div>
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() =>
                    setPage((value) => Math.max(1, value - 1))
                  }
                >
                  <ChevronLeft size={17} />
                  Previous
                </button>

                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() =>
                    setPage((value) => Math.min(totalPages, value + 1))
                  }
                >
                  Next
                  <ChevronRight size={17} />
                </button>
              </div>
            </footer>
          </>
        )}
      </div>

      {showGenerate && (
        <div
          className="bills-modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !generating) {
              setShowGenerate(false)
            }
          }}
        >
          <div
            className="bills-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="bills-generate-title"
          >
            <div className="bills-modal-header">
              <div>
                <span className="bills-modal-icon">
                  <CalendarDays size={20} />
                </span>

                <div>
                  <h2 id="bills-generate-title">Generate monthly bill</h2>
                  <p>
                    Create a statement for one customer and billing month.
                  </p>
                </div>
              </div>

              <button
                type="button"
                className="bills-icon-button"
                onClick={() => setShowGenerate(false)}
                disabled={generating}
                aria-label="Close"
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={generateBill} className="bills-form">
              <label>
                <span>Customer *</span>

                <select
                  required
                  value={generateForm.customerId}
                  disabled={customersLoading || customers.length === 0}
                  onChange={(event) =>
                    setGenerateForm((previous) => ({
                      ...previous,
                      customerId: event.target.value,
                    }))
                  }
                >
                  <option value="">
                    {customersLoading
                      ? 'Loading customers…'
                      : customersError
                        ? 'Customers unavailable'
                        : 'Select customer'}
                  </option>

                  {customers.map((customer) => (
                    <option
                      key={customerId(customer)}
                      value={customerId(customer)}
                    >
                      {customer.fullName} · {customer.mobile}
                    </option>
                  ))}
                </select>

                {customersError && (
                  <small className="bills-muted">
                    {customersError}
                  </small>
                )}
              </label>

              <div className="bills-form-row">
                <label>
                  <span>Billing month *</span>

                  <select
                    value={generateForm.billingMonth}
                    onChange={(event) =>
                      setGenerateForm((previous) => ({
                        ...previous,
                        billingMonth: event.target.value,
                      }))
                    }
                  >
                    {MONTHS.map((month, index) => (
                      <option key={month} value={index + 1}>
                        {month}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  <span>Billing year *</span>

                  <select
                    value={generateForm.billingYear}
                    onChange={(event) =>
                      setGenerateForm((previous) => ({
                        ...previous,
                        billingYear: event.target.value,
                      }))
                    }
                  >
                    {Array.from(
                      { length: 8 },
                      (_, index) => now.getFullYear() - index,
                    ).map((year) => (
                      <option key={year} value={year}>
                        {year}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {generateError && (
                <div className="bills-form-error">
                  <AlertCircle size={17} />
                  {generateError}
                </div>
              )}

              <div className="bills-form-note">
                You can generate a bill for an ongoing or completed month.
                If a bill already exists for this customer and month, it will
                be recalculated using the latest milk entries while preserving
                recorded payments and credits. Regeneration may be rejected if
                the recalculated amount is lower than the payments and credits
                already applied.
              </div>

              <div className="bills-modal-actions">
                <button
                  className="bills-button bills-button-secondary"
                  type="button"
                  onClick={() => setShowGenerate(false)}
                  disabled={generating}
                >
                  Cancel
                </button>

                <button
                  className="bills-button bills-button-primary"
                  type="submit"
                  disabled={
                    generating ||
                    customersLoading ||
                    customers.length === 0
                  }
                >
                  {generating ? <><LoaderCircle size={16} className="bills-spin" /> Generating / recalculating bill…</> : 'Generate / regenerate bill'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {(detailLoading || detailError || selectedBill) && (
        <div
          className="bills-modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setSelectedBill(null)
              setDetailError('')
            }
          }}
        >
          <div
            className="bills-modal bills-detail-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="bills-detail-title"
          >
            <div className="bills-modal-header">
              <div>
                <span className="bills-modal-icon">
                  <FileText size={20} />
                </span>

                <div>
                  <h2 id="bills-detail-title">Bill details</h2>
                  <p>
                    {selectedBill?.customer?.fullName || 'Monthly statement'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                className="bills-icon-button"
                onClick={() => {
                  setSelectedBill(null)
                  setDetailError('')
                }}
                aria-label="Close"
              >
                <X size={20} />
              </button>
            </div>

            {detailLoading ? (
              <div className="bills-state">
                <RefreshCw className="bills-spin" size={22} />
                Loading bill details…
              </div>
            ) : detailError ? (
              <div className="bills-form-error">
                <AlertCircle size={17} />
                {detailError}
              </div>
            ) : selectedBill ? (
              <div className="bills-detail-content">
                <div className="bills-detail-summary">
                  <div>
                    <span>Billing period</span>
                    <strong>
                      {monthLabel(
                        selectedBill.billingMonth,
                        selectedBill.billingYear,
                      )}
                    </strong>
                  </div>

                  <div>
                    <span>Status</span>
                    <StatusBadge status={selectedBill.status} />
                  </div>

                  <div>
                    <span>Customer mobile</span>
                    <strong>{selectedBill.customer?.mobile || '—'}</strong>
                  </div>

                  <div>
                    <span>Generated</span>
                    <strong>{dateLabel(selectedBill.generatedAt)}</strong>
                  </div>
                </div>

                <h3>Statement summary</h3>

                <div className="bills-detail-rows">
                  <div>
                    <span>Milk charges</span>
                    <strong>{currency(selectedBill.milkCharges)}</strong>
                  </div>

                  <div>
                    <span>Adjustments</span>
                    <strong>{currency(selectedBill.adjustmentTotal)}</strong>
                  </div>

                  <div>
                    <span>Current period amount</span>
                    <strong>{currency(selectedBill.periodAmountDue)}</strong>
                  </div>

                  <div>
                    <span>Opening balance snapshot</span>
                    <strong>{currency(selectedBill.openingBalanceSnapshot)}</strong>
                  </div>

                  <div>
                    <span>Statement total due</span>
                    <strong>{currency(selectedBill.statementTotalDue)}</strong>
                  </div>

                  <div>
                    <span>Payments received</span>
                    <strong>{currency(selectedBill.totalPaid)}</strong>
                  </div>

                  <div>
                    <span>Credit applied</span>
                    <strong>{currency(selectedBill.creditApplied)}</strong>
                  </div>

                  <div className="bills-detail-total">
                    <span>Balance due</span>
                    <strong>{currency(selectedBill.balanceDue)}</strong>
                  </div>
                </div>

                <h3>Milk entry breakdown</h3>

                {Array.isArray(selectedBill.milkEntries) &&
                selectedBill.milkEntries.length > 0 ? (
                  <div className="bills-breakdown-wrap">
                    <table className="bills-breakdown">
                      <thead>
                        <tr>
                          <th>Date</th>
                          <th>Session</th>
                          <th>Qty.</th>
                          <th>Rate</th>
                          <th>Amount</th>
                        </tr>
                      </thead>

                      <tbody>
                        {selectedBill.milkEntries.map((entry, index) => (
                          <tr
                            key={`${entry.milkEntry || index}-${index}`}
                          >
                            <td>{dateLabel(entry.deliveryDate)}</td>
                            <td>
                              {entry.session === 'MORNING'
                                ? 'Morning'
                                : 'Evening'}
                            </td>
                            <td>{Number(entry.quantity || 0)} L</td>
                            <td>{currency(entry.pricePerLitre)}/L</td>
                            <td>{currency(entry.amount)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="bills-muted">
                    No milk entries are included in this statement.
                  </p>
                )}

                {Array.isArray(selectedBill.adjustments) &&
                  selectedBill.adjustments.length > 0 && (
                    <>
                      <h3>Adjustments</h3>

                      <div className="bills-detail-rows">
                        {selectedBill.adjustments.map((adjustment, index) => (
                          <div
                            key={`${adjustment.adjustment || index}-${index}`}
                          >
                            <span>
                              {adjustment.type} ·{' '}
                              {adjustment.description || 'Adjustment'}
                            </span>
                            <strong>{currency(adjustment.amount)}</strong>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
              </div>
            ) : null}
          </div>
        </div>
      )}
    </section>
  )
}

export default Bills