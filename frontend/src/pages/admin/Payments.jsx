import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  Clock,
  CreditCard,
  Download,
  LoaderCircle,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Wallet,
  X,
} from 'lucide-react'
import api from '../../services/api'
import { useToast } from '../../context/ToastContext'
import './Payments.css'

const PAGE_LIMIT = 10

const methods = [
  { value: 'CASH', label: 'Cash' },
  { value: 'UPI', label: 'UPI' },
  { value: 'BANK_TRANSFER', label: 'Bank transfer' },
  { value: 'CHEQUE', label: 'Cheque' },
  { value: 'OTHER', label: 'Other' },
]

const money = (value) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(Number(value || 0))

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

const today = () => {
  const date = new Date()
  const offset = date.getTimezoneOffset()
  return new Date(date.getTime() - offset * 60000).toISOString().slice(0, 10)
}

function Payments() {
  const toast = useToast()
  const actionLocks = useRef({
    recordPayment: false,
    reversePayment: false,
    applyCredit: false,
    downloadReceipt: false,
  })
  const [downloadingReceiptId, setDownloadingReceiptId] = useState(null)
  const [payments, setPayments] = useState([])
  const [pagination, setPagination] = useState({
    total: 0,
    page: 1,
    limit: PAGE_LIMIT,
    totalPages: 1,
  })
  const [customers, setCustomers] = useState([])
  const [filters, setFilters] = useState({
    customerId: '',
    paymentMethod: '',
    fromDate: '',
    toDate: '',
  })
  const [pageNumber, setPageNumber] = useState(1)
  const [loading, setLoading] = useState(true)
  const [customersLoading, setCustomersLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [showRecordForm, setShowRecordForm] = useState(false)
  const [savingPayment, setSavingPayment] = useState(false)
  const [paymentForm, setPaymentForm] = useState({
    customerId: '',
    amountReceived: '',
    paymentDate: today(),
    paymentMethod: 'CASH',
    receiptReference: '',
    notes: '',
  })

  const [reverseTarget, setReverseTarget] = useState(null)
  const [reverseReason, setReverseReason] = useState('')
  const [reversing, setReversing] = useState(false)

  const [creditCustomerId, setCreditCustomerId] = useState('')
  const [credit, setCredit] = useState(null)
  const [creditTransactions, setCreditTransactions] = useState([])
  const [creditLoading, setCreditLoading] = useState(false)
  const [applyingCredit, setApplyingCredit] = useState(false)

  const loadCustomers = useCallback(async () => {
    setCustomersLoading(true)
    try {
      const response = await api.get('/admin/customers', {
        params: { page: 1, limit: 100, status: 'ACTIVE' },
      })
      setCustomers(response.data?.customers || [])
    } catch (requestError) {
      setError(
        requestError.response?.data?.message ||
        'Unable to load customers. Payment recording and credit lookup may be unavailable.',
      )
    } finally {
      setCustomersLoading(false)
    }
  }, [])

  const loadPayments = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const params = {
        page: pageNumber,
        limit: PAGE_LIMIT,
        ...Object.fromEntries(
          Object.entries(filters).filter(([, value]) => value !== ''),
        ),
      }

      const response = await api.get('/admin/payments', { params })
      if (!response.data?.success) {
        throw new Error('Unable to retrieve payments.')
      }

      setPayments(response.data.data?.payments || [])
      setPagination(response.data.data?.pagination || {
        total: 0,
        page: 1,
        limit: PAGE_LIMIT,
        totalPages: 1,
      })
    } catch (requestError) {
      setError(
        requestError.response?.data?.message ||
        requestError.message ||
        'Failed to load payments.',
      )
    } finally {
      setLoading(false)
    }
  }, [filters, pageNumber])

  const loadCredit = useCallback(async (customerId) => {
    if (!customerId) {
      setCredit(null)
      setCreditTransactions([])
      return
    }

    setCreditLoading(true)
    setError('')
    try {
      const [balanceResponse, transactionsResponse] = await Promise.all([
        api.get(`/admin/credits/${customerId}`),
        api.get(`/admin/credits/${customerId}/transactions`, {
          params: { page: 1, limit: 10 },
        }),
      ])

      setCredit(balanceResponse.data?.data || null)
      setCreditTransactions(
        transactionsResponse.data?.data?.transactions || [],
      )
    } catch (requestError) {
      setCredit(null)
      setCreditTransactions([])
      setError(
        requestError.response?.data?.message ||
        'Failed to load customer credit.',
      )
    } finally {
      setCreditLoading(false)
    }
  }, [])

  useEffect(() => {
    loadCustomers()
  }, [loadCustomers])

  useEffect(() => {
    loadPayments()
  }, [loadPayments])

  useEffect(() => {
    loadCredit(creditCustomerId)
  }, [creditCustomerId, loadCredit])

  const downloadPaymentReceipt = async (payment) => {
    if (actionLocks.current.downloadReceipt) return
    actionLocks.current.downloadReceipt = true
    setDownloadingReceiptId(payment._id)
    setError('')
    setNotice('')
    try {
      const response = await api.get(
        `/admin/payments/${payment._id}/receipt`,
        { responseType: 'blob' }
      )
      const blobUrl = window.URL.createObjectURL(
        new Blob([response.data], { type: 'application/pdf' })
      )
      const link = document.createElement('a')
      link.href = blobUrl
      link.download = `Raithu-Palu-Receipt-${String(payment._id).slice(-8)}.pdf`
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.URL.revokeObjectURL(blobUrl)
      setNotice('Payment receipt downloaded successfully.')
      toast.success('Payment receipt downloaded successfully.')
    } catch (requestError) {
      let message =
        requestError.response?.data?.message ||
        requestError.message ||
        'Unable to download payment receipt.'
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
    } finally {
      actionLocks.current.downloadReceipt = false
      setDownloadingReceiptId(null)
    }
  }

  const updatePaymentField = (event) => {
    const { name, value } = event.target
    setPaymentForm((current) => ({ ...current, [name]: value }))
  }

  const recordPayment = async (event) => {
    event.preventDefault()
    if (actionLocks.current.recordPayment) return
    setNotice('')
    setError('')

    if (!paymentForm.customerId) {
      setError('Select a customer before recording a payment.')
      return
    }

    const amount = Number(paymentForm.amountReceived)
    if (!Number.isFinite(amount) || amount <= 0 || !Number.isInteger(amount * 100)) {
      setError('Enter a valid positive amount with at most two decimal places.')
      return
    }

    actionLocks.current.recordPayment = true
    setSavingPayment(true)
    try {
      await api.post(
        '/admin/payments',
        {
          customerId: paymentForm.customerId,
          amountReceived: amount,
          paymentDate: paymentForm.paymentDate,
          paymentMethod: paymentForm.paymentMethod,
          receiptReference: paymentForm.receiptReference.trim(),
          notes: paymentForm.notes.trim(),
        },
        {
          headers: {
            'Idempotency-Key': crypto.randomUUID(),
          },
        },
      )

      setNotice('Payment recorded. The server allocated it to outstanding bills in FIFO order.')
      toast.success('Payment recorded successfully.')
      setShowRecordForm(false)
      setPaymentForm({
        customerId: '',
        amountReceived: '',
        paymentDate: today(),
        paymentMethod: 'CASH',
        receiptReference: '',
        notes: '',
      })
      await loadPayments()
      if (creditCustomerId) await loadCredit(creditCustomerId)
    } catch (requestError) {
      const message = requestError.response?.data?.message || 'Payment could not be recorded.'
      setError(message)
      toast.error(message)
    } finally {
      actionLocks.current.recordPayment = false
      setSavingPayment(false)
    }
  }

  const reversePayment = async (event) => {
    event.preventDefault()
    if (actionLocks.current.reversePayment || !reverseTarget) return

    if (reverseReason.trim().length < 3) {
      setError('Enter a reversal reason of at least 3 characters.')
      return
    }

    actionLocks.current.reversePayment = true
    setReversing(true)
    setError('')
    setNotice('')
    try {
      await api.patch(`/admin/payments/${reverseTarget._id}/reverse`, {
        reason: reverseReason.trim(),
      })

      setNotice('Payment reversed successfully.')
      toast.success('Payment reversed successfully.')
      setReverseTarget(null)
      setReverseReason('')
      await loadPayments()
    } catch (requestError) {
      const message = requestError.response?.data?.message || 'Payment reversal failed.'
      setError(message)
      toast.error(message)
    } finally {
      actionLocks.current.reversePayment = false
      setReversing(false)
    }
  }

  const applyCredit = async () => {
    if (actionLocks.current.applyCredit || !creditCustomerId || !credit?.availableCredit) return

    const confirmed = window.confirm(
      `Apply ${money(credit.availableCredit)} to this customer's oldest outstanding bills?`,
    )
    if (!confirmed) return

    actionLocks.current.applyCredit = true
    setApplyingCredit(true)
    setError('')
    setNotice('')
    try {
      const response = await api.post(`/admin/credits/${creditCustomerId}/apply`)
      const message = `Applied ${money(response.data?.data?.totalApplied)} to outstanding bills. Remaining credit: ${money(response.data?.data?.remainingCredit)}.`
      setNotice(message)
      toast.success(message)
      await loadCredit(creditCustomerId)
      await loadPayments()
    } catch (requestError) {
      const message = requestError.response?.data?.message || 'Unable to apply customer credit.'
      setError(message)
      toast.error(message)
    } finally {
      actionLocks.current.applyCredit = false
      setApplyingCredit(false)
    }
  }

  const changeFilter = (name, value) => {
    setFilters((current) => ({ ...current, [name]: value }))
    setPageNumber(1)
  }

  const clearFilters = () => {
    setFilters({
      customerId: '',
      paymentMethod: '',
      fromDate: '',
      toDate: '',
    })
    setPageNumber(1)
  }

  const activePayments = payments.filter((payment) => payment.status === 'ACTIVE')
  const pageCollected = activePayments.reduce(
    (total, payment) => total + Number(payment.amountReceived || 0),
    0,
  )

  return (
    <div className="payments-page">
      <header className="payments-header">
        <div>
          <span className="payments-eyebrow">FINANCIAL MANAGEMENT</span>
          <h1>Payments & Credit</h1>
          <p>Record customer payments, review allocations and manage available credit.</p>
        </div>
        <div className="payments-header-actions">
          <button className="payments-button secondary" onClick={loadPayments} disabled={loading}>
            <RefreshCw size={16} className={loading ? 'spin' : ''} />
            Refresh
          </button>
          <button className="payments-button primary" onClick={() => setShowRecordForm(true)}>
            <Plus size={17} />
            Record payment
          </button>
        </div>
      </header>

      {(error || notice) && (
        <div className={`payments-alert ${error ? 'error' : 'success'}`}>
          {error ? <AlertCircle size={18} /> : <CheckCircle2 size={18} />}
          <span>{error || notice}</span>
          <button onClick={() => { setError(''); setNotice('') }} aria-label="Dismiss message">
            <X size={16} />
          </button>
        </div>
      )}

      <section className="payments-summary-grid">
        <article className="payments-summary-card">
          <span className="summary-icon green"><CreditCard size={20} /></span>
          <div><small>Payments on this page</small><strong>{payments.length}</strong></div>
        </article>
        <article className="payments-summary-card">
          <span className="summary-icon blue"><ArrowDownLeft size={20} /></span>
          <div><small>Active collection on this page</small><strong>{money(pageCollected)}</strong></div>
        </article>
        <article className="payments-summary-card">
          <span className="summary-icon amber"><Clock size={20} /></span>
          <div><small>Total matching records</small><strong>{pagination.total}</strong></div>
        </article>
      </section>

      <section className="payments-panel">
        <div className="payments-panel-heading">
          <div>
            <h2>Payment records</h2>
            <p>Payments are allocated to the oldest outstanding bills first.</p>
          </div>
          <span className="payments-count">{pagination.total} records</span>
        </div>

        <div className="payments-filters">
          <label>
            <span>Customer</span>
            <select value={filters.customerId} onChange={(e) => changeFilter('customerId', e.target.value)}>
              <option value="">All customers</option>
              {customers.map((customer) => (
                <option key={customer._id} value={customer._id}>
                  {customer.fullName} · {customer.mobile}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Payment method</span>
            <select value={filters.paymentMethod} onChange={(e) => changeFilter('paymentMethod', e.target.value)}>
              <option value="">All methods</option>
              {methods.map((method) => <option key={method.value} value={method.value}>{method.label}</option>)}
            </select>
          </label>
          <label>
            <span>From date</span>
            <input type="date" value={filters.fromDate} onChange={(e) => changeFilter('fromDate', e.target.value)} />
          </label>
          <label>
            <span>To date</span>
            <input type="date" value={filters.toDate} onChange={(e) => changeFilter('toDate', e.target.value)} />
          </label>
          <button className="payments-button filter-clear" onClick={clearFilters}>Clear</button>
        </div>

        <div className="payments-table-wrap">
          <table className="payments-table">
            <thead>
              <tr>
                <th>Customer</th>
                <th>Date</th>
                <th>Amount</th>
                <th>Method</th>
                <th>Allocations</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan="7" className="payments-empty"><LoaderCircle className="spin" /> Loading payments…</td></tr>
              ) : payments.length === 0 ? (
                <tr><td colSpan="7" className="payments-empty">No payment records match these filters.</td></tr>
              ) : payments.map((payment) => (
                <tr key={payment._id}>
                  <td>
                    <strong>{payment.customer?.fullName || 'Unknown customer'}</strong>
                    <small>{payment.customer?.mobile || '—'}</small>
                  </td>
                  <td>{formatDate(payment.paymentDate)}</td>
                  <td className="amount-cell">{money(payment.amountReceived)}</td>
                  <td>{payment.paymentMethod?.replaceAll('_', ' ')}</td>
                  <td>
                    <div className="allocation-cell">
                      {(payment.allocations || []).length === 0 ? 'No bill allocation' : (
                        payment.allocations.map((allocation, index) => (
                          <span key={`${payment._id}-${index}`}>
                            {allocation.bill
                              ? `${String(allocation.bill.billingMonth).padStart(2, '0')}/${allocation.bill.billingYear}`
                              : 'Bill'}: {money(allocation.amount)}
                          </span>
                        ))
                      )}
                      {Number(payment.unallocatedAmount || 0) > 0 && (
                        <span className="credit-generated">Credit: {money(payment.unallocatedAmount)}</span>
                      )}
                    </div>
                  </td>
                  <td><span className={`payment-status ${payment.status === 'ACTIVE' ? 'active' : 'reversed'}`}>{payment.status}</span></td>
                  <td>
                    <div className="payment-row-actions">
                      <button
                        className="table-action receipt-download"
                        onClick={() => downloadPaymentReceipt(payment)}

                        disabled={Boolean(downloadingReceiptId)}

                        title="Download payment receipt PDF"

                        >

                          {downloadingReceiptId === payment._id

                            ? <LoaderCircle size={15} className="spin" />

                            : <Download size={15} />}

                          {downloadingReceiptId === payment._id ? "Downloading…" : "Receipt"}
                      </button>
                      {payment.status === 'ACTIVE' ? (
                        <button
                          className="table-action danger"
                          onClick={() => { setReverseTarget(payment); setReverseReason('') }}
                          title="Reverse payment"
                        >
                          <RotateCcw size={15} /> Reverse
                        </button>
                      ) : <span className="muted-text">—</span>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="payments-pagination">
          <span>Page {pagination.page || pageNumber} of {Math.max(1, pagination.totalPages || 1)}</span>
          <div>
            <button disabled={pageNumber <= 1 || loading} onClick={() => setPageNumber((value) => value - 1)}>
              <ChevronLeft size={17} /> Previous
            </button>
            <button disabled={pageNumber >= (pagination.totalPages || 1) || loading} onClick={() => setPageNumber((value) => value + 1)}>
              Next <ChevronRight size={17} />
            </button>
          </div>
        </div>
      </section>

      <section className="payments-panel credit-panel">
        <div className="payments-panel-heading">
          <div>
            <h2>Customer credit</h2>
            <p>View account credit and apply it against the customer's oldest unpaid bills.</p>
          </div>
          <span className="credit-heading-icon"><Wallet size={21} /></span>
        </div>

        <div className="credit-selector">
          <label>
            <span>Select customer</span>
            <select value={creditCustomerId} onChange={(e) => setCreditCustomerId(e.target.value)} disabled={customersLoading}>
              <option value="">Choose a customer</option>
              {customers.map((customer) => (
                <option key={customer._id} value={customer._id}>
                  {customer.fullName} · {customer.mobile}
                </option>
              ))}
            </select>
          </label>
          {creditCustomerId && (
            <button className="payments-button secondary" onClick={() => loadCredit(creditCustomerId)} disabled={creditLoading}>
              <RefreshCw size={15} /> Refresh credit
            </button>
          )}
        </div>

        {!creditCustomerId ? (
          <div className="credit-placeholder">Select a customer to view their credit balance and transaction history.</div>
        ) : creditLoading ? (
          <div className="credit-placeholder"><LoaderCircle className="spin" /> Loading credit details…</div>
        ) : credit ? (
          <>
            <div className="credit-balance-card">
              <div>
                <small>Available account credit</small>
                <strong>{money(credit.availableCredit)}</strong>
                <span>{credit.customer?.fullName || 'Selected customer'} · {credit.customer?.mobile || ''}</span>
              </div>
              <button
                className="payments-button primary"
                onClick={applyCredit}
                disabled={applyingCredit || Number(credit.availableCredit) <= 0}
              >
                {applyingCredit ? <LoaderCircle size={16} className="spin" /> : <ArrowUpRight size={16} />}
                Apply to outstanding bills
              </button>
            </div>

            <div className="credit-transactions-heading">
              <h3>Credit transactions</h3>
              <span>Latest 10 entries</span>
            </div>
            <div className="credit-transactions">
              {creditTransactions.length === 0 ? (
                <p className="credit-placeholder">No credit transactions found.</p>
              ) : creditTransactions.map((transaction) => (
                <div className="credit-transaction" key={transaction._id}>
                  <span className={`transaction-type ${transaction.type === 'CREDIT' ? 'positive' : 'negative'}`}>
                    {transaction.type === 'CREDIT' ? <ArrowDownLeft size={16} /> : <ArrowUpRight size={16} />}
                  </span>
                  <div className="transaction-copy">
                    <strong>{transaction.source?.replaceAll('_', ' ')}</strong>
                    <small>{transaction.description || 'Account credit transaction'} · {formatDate(transaction.transactionDate)}</small>
                  </div>
                  <strong className={transaction.type === 'CREDIT' ? 'positive-text' : 'negative-text'}>
                    {transaction.type === 'CREDIT' ? '+' : '−'}{money(transaction.amount)}
                  </strong>
                </div>
              ))}
            </div>
          </>
        ) : (
          <div className="credit-placeholder">Credit information could not be loaded.</div>
        )}
      </section>

      {showRecordForm && (
        <div className="payments-modal-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget && !savingPayment) setShowRecordForm(false)
        }}>
          <section className="payments-modal" role="dialog" aria-modal="true" aria-labelledby="record-payment-title">
            <div className="payments-modal-heading">
              <div><span className="payments-eyebrow">NEW TRANSACTION</span><h2 id="record-payment-title">Record payment</h2></div>
              <button onClick={() => setShowRecordForm(false)} disabled={savingPayment} aria-label="Close"><X size={20} /></button>
            </div>
            <form onSubmit={recordPayment}>
              <label>Customer
                <select name="customerId" value={paymentForm.customerId} onChange={updatePaymentField} required>
                  <option value="">Select customer</option>
                  {customers.map((customer) => <option key={customer._id} value={customer._id}>{customer.fullName} · {customer.mobile}</option>)}
                </select>
              </label>
              <div className="payments-form-grid">
                <label>Amount (₹)
                  <input name="amountReceived" type="number" min="0.01" step="0.01" value={paymentForm.amountReceived} onChange={updatePaymentField} placeholder="e.g. 1500" required />
                </label>
                <label>Payment date
                  <input name="paymentDate" type="date" max={today()} value={paymentForm.paymentDate} onChange={updatePaymentField} required />
                </label>
                <label>Payment method
                  <select name="paymentMethod" value={paymentForm.paymentMethod} onChange={updatePaymentField}>
                    {methods.map((method) => <option key={method.value} value={method.value}>{method.label}</option>)}
                  </select>
                </label>
                <label>Receipt reference
                  <input name="receiptReference" maxLength="100" value={paymentForm.receiptReference} onChange={updatePaymentField} placeholder="Optional transaction ID" />
                </label>
              </div>
              <label>Notes
                <textarea name="notes" rows="3" maxLength="500" value={paymentForm.notes} onChange={updatePaymentField} placeholder="Optional payment notes" />
              </label>
              <p className="payments-form-hint">The backend allocates the payment to the oldest outstanding bills first. Any excess becomes customer credit.</p>
              <div className="payments-modal-actions">
                <button type="button" className="payments-button secondary" onClick={() => setShowRecordForm(false)} disabled={savingPayment}>Cancel</button>
                <button type="submit" className="payments-button primary" disabled={savingPayment || customersLoading}>
                  {savingPayment ? <LoaderCircle size={16} className="spin" /> : <Plus size={16} />}
                  {savingPayment ? 'Saving…' : 'Save payment'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {reverseTarget && (
        <div className="payments-modal-backdrop" role="presentation">
          <section className="payments-modal compact" role="dialog" aria-modal="true" aria-labelledby="reverse-payment-title">
            <div className="payments-modal-heading">
              <div><span className="payments-eyebrow">PAYMENT REVERSAL</span><h2 id="reverse-payment-title">Reverse this payment?</h2></div>
              <button onClick={() => setReverseTarget(null)} disabled={reversing} aria-label="Close"><X size={20} /></button>
            </div>
            <div className="reverse-warning">
              <AlertCircle size={18} />
              <span>Only the customer's latest active payment can be reversed. Payments that generated unallocated credit cannot currently be reversed.</span>
            </div>
            <p className="reverse-payment-summary">
              {reverseTarget.customer?.fullName || 'Customer'} · {money(reverseTarget.amountReceived)} · {formatDate(reverseTarget.paymentDate)}
            </p>
            <form onSubmit={reversePayment}>
              <label>Reason for reversal
                <textarea rows="3" minLength="3" maxLength="500" value={reverseReason} onChange={(e) => setReverseReason(e.target.value)} placeholder="Explain why this payment is being reversed…" required />
              </label>
              <div className="payments-modal-actions">
                <button type="button" className="payments-button secondary" onClick={() => setReverseTarget(null)} disabled={reversing}>Cancel</button>
                <button type="submit" className="payments-button danger" disabled={reversing || reverseReason.trim().length < 3}>
                  {reversing ? <LoaderCircle size={16} className="spin" /> : <RotateCcw size={16} />}
                  Confirm reversal
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  )
}

export default Payments
