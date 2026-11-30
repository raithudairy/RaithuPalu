
import { useEffect, useMemo, useRef, useState } from 'react'
import {
    AlertCircle,
    LoaderCircle,
    ArrowLeft,
    CalendarDays,
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    ClipboardList,
    History,
    Droplets,
    Pencil,
    Plus,
    RefreshCw,
    Search,
    Trash2,
    Users,
    X,
} from 'lucide-react'
import api from '../../services/api'
import { useToast } from '../../context/ToastContext'
import './MilkEntries.css'

const QUANTITIES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]
const PRICES = [80, 90, 100]
const PAGE_SIZE = 20

function getLocalDate() {
    const now = new Date()
    return new Date(now.getTime() - now.getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 10)
}

function formatDate(value) {
    if (!value) return '—'
    const date = new Date(value)
    if (Number.isNaN(date.getTime())) return '—'
    return date.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
    })
}

function money(value) {
    return `₹${Number(value || 0).toFixed(2)}`
}

function getError(error, fallback) {
    return error?.response?.data?.message ||
        error?.response?.data?.error ||
        fallback
}

function customerId(customer) {
    return customer?._id || customer?.id || ''
}

function customerName(customer) {
    return customer?.fullName || customer?.name || 'Unknown customer'
}

function MilkEntries() {
    const toast = useToast()
    const today = getLocalDate()

    const [customers, setCustomers] = useState([])
    const [customersLoading, setCustomersLoading] = useState(true)
    const [customersError, setCustomersError] = useState('')
    const [search, setSearch] = useState('')
    const [statusFilter, setStatusFilter] = useState('ALL')
    const [selectedCustomerId, setSelectedCustomerId] = useState('')

    const [selectedCustomer, setSelectedCustomer] = useState(null)
    const [entries, setEntries] = useState([])
    const [entriesLoading, setEntriesLoading] = useState(false)
    const [entriesError, setEntriesError] = useState('')
    const [entryPage, setEntryPage] = useState(1)
    const [entryPagination, setEntryPagination] = useState({
        currentPage: 1,
        totalPages: 1,
        totalEntries: 0,
    })
    const [entryDateFilter, setEntryDateFilter] = useState('')

    const [showCreateForm, setShowCreateForm] = useState(false)
    const [createForm, setCreateForm] = useState({
        deliveryDate: today,
        session: 'MORNING',
        quantity: '',
        pricePerLitre: '80',
    })
    const [existingSessions, setExistingSessions] = useState([])
    const [sessionCheckLoading, setSessionCheckLoading] = useState(false)
    const [sessionCheckError, setSessionCheckError] = useState('')

    const availableSessions = ['MORNING', 'EVENING'].filter(
        (session) => !existingSessions.includes(session),
    )

    const [dialogMode, setDialogMode] = useState('')
        const [historyEntry, setHistoryEntry] = useState(null)
const [activeEntry, setActiveEntry] = useState(null)
    const [editForm, setEditForm] = useState({
        deliveryDate: today,
        session: 'MORNING',
        quantity: '1',
        pricePerLitre: '80',
        reason: '',
    })
    const [deleteReason, setDeleteReason] = useState('')

    const [submitting, setSubmitting] = useState(false)
    const actionLock = useRef(false)
    const [formError, setFormError] = useState('')
    const [successMessage, setSuccessMessage] = useState('')
    const [refreshKey, setRefreshKey] = useState(0)

    const filteredCustomers = useMemo(() => {
        const normalizedSearch = search.trim().toLowerCase()

        return customers.filter((customer) => {
            const matchesSearch =
                !normalizedSearch ||
                customerName(customer).toLowerCase().includes(normalizedSearch) ||
                String(customer.mobile || '').includes(normalizedSearch)

            const status = String(customer.status || '').toUpperCase()
            const matchesStatus =
                statusFilter === 'ALL' || status === statusFilter

            return matchesSearch && matchesStatus
        })
    }, [customers, search, statusFilter])

    const selectedSchedule = selectedCustomer?.milkSchedule || {}

    const customerStats = useMemo(() => {
        return entries.reduce(
            (result, entry) => {
                const quantity = Number(entry.quantity || 0)
                if (entry.session === 'MORNING') result.morning += quantity
                if (entry.session === 'EVENING') result.evening += quantity
                result.total += quantity
                return result
            },
            { morning: 0, evening: 0, total: 0 },
        )
    }, [entries])

    // Load all customer pages, not just the first 100.
    useEffect(() => {
        let cancelled = false

        async function fetchCustomers() {
            setCustomersLoading(true)
            setCustomersError('')

            try {
                const firstResponse = await api.get('/admin/customers', {
                    params: { page: 1, limit: 100 },
                })

                const firstData = firstResponse.data?.customers || []
                const firstPagination = firstResponse.data?.pagination || {}
                const totalPages = Math.max(1, Number(firstPagination.totalPages || 1))

                let allCustomers = Array.isArray(firstData) ? firstData : []

                if (totalPages > 1) {
                    const remainingPages = await Promise.all(
                        Array.from({ length: totalPages - 1 }, (_, index) =>
                            api.get('/admin/customers', {
                                params: { page: index + 2, limit: 100 },
                            }),
                        ),
                    )

                    for (const response of remainingPages) {
                        const pageCustomers = response.data?.customers || []
                        if (Array.isArray(pageCustomers)) {
                            allCustomers = allCustomers.concat(pageCustomers)
                        }
                    }
                }

                if (!cancelled) setCustomers(allCustomers)
            } catch (error) {
                if (!cancelled) {
                    setCustomersError(getError(error, 'Unable to load customers.'))
                }
            } finally {
                if (!cancelled) setCustomersLoading(false)
            }
        }

        fetchCustomers()

        return () => {
            cancelled = true
        }
    }, [refreshKey])

    // Load selected customer's profile and recent milk entries.
    useEffect(() => {
        if (!selectedCustomerId) {
            return undefined
        }

        let cancelled = false

        async function fetchCustomerRecords() {
            setEntriesLoading(true)
            setEntriesError('')
            setSuccessMessage('')

            try {
                const params = {
                    customerId: selectedCustomerId,
                    page: entryPage,
                    limit: PAGE_SIZE,
                }

                if (entryDateFilter) params.date = entryDateFilter

                const [customerResponse, entriesResponse] = await Promise.all([
                    api.get(`/admin/customers/${selectedCustomerId}`),
                    api.get('/admin/milk-entries', { params }),
                ])

                if (cancelled) return

                const customer =
                    customerResponse.data?.customer ||
                    customers.find((item) => customerId(item) === selectedCustomerId)

                setSelectedCustomer(customer || null)

                const entryData = entriesResponse.data?.data || []
                const pagination = entriesResponse.data?.pagination || {}

                setEntries(Array.isArray(entryData) ? entryData : [])
                setEntryPagination({
                    currentPage: pagination.currentPage || entryPage,
                    totalPages: pagination.totalPages || 1,
                    totalEntries: pagination.totalEntries || 0,
                })
            } catch (error) {
                if (!cancelled) {
                    setEntriesError(getError(error, 'Unable to load customer milk entries.'))
                }
            } finally {
                if (!cancelled) setEntriesLoading(false)
            }
        }

        fetchCustomerRecords()

        return () => {
            cancelled = true
        }
    }, [selectedCustomerId, entryPage, entryDateFilter, refreshKey, customers])

    // Check which sessions are already recorded for the selected customer/date.
    // The API excludes soft-deleted entries, so a deleted session becomes available again.
    useEffect(() => {
        if (!showCreateForm || !selectedCustomerId || !createForm.deliveryDate) {
            return undefined
        }

        let cancelled = false

        async function checkExistingSessions() {
            setSessionCheckLoading(true)
            setSessionCheckError('')
            setExistingSessions([])

            try {
                const response = await api.get('/admin/milk-entries', {
                    params: {
                        customerId: selectedCustomerId,
                        date: createForm.deliveryDate,
                        page: 1,
                        limit: 100,
                    },
                })

                if (cancelled) return

                const records = Array.isArray(response.data?.data)
                    ? response.data.data
                    : []
                const sessions = [...new Set(
                    records
                        .map((entry) => entry.session)
                        .filter((session) => ['MORNING', 'EVENING'].includes(session)),
                )]

                setExistingSessions(sessions)
                setCreateForm((previous) => {
                    const nextAvailable = ['MORNING', 'EVENING'].find(
                        (session) => !sessions.includes(session),
                    )

                    if (!nextAvailable) {
                        return { ...previous, session: '', quantity: '' }
                    }

                    if (sessions.includes(previous.session)) {
                        const scheduled = selectedCustomer?.milkSchedule?.[nextAvailable.toLowerCase()]
                        return {
                            ...previous,
                            session: nextAvailable,
                            quantity: scheduled != null ? String(scheduled) : '',
                        }
                    }

                    return previous
                })
            } catch (error) {
                if (!cancelled) {
                    setSessionCheckError(
                        getError(error, 'Unable to check existing sessions for this date.'),
                    )
                }
            } finally {
                if (!cancelled) setSessionCheckLoading(false)
            }
        }

        checkExistingSessions()

        return () => {
            cancelled = true
        }
    }, [
        showCreateForm,
        selectedCustomerId,
        createForm.deliveryDate,
        selectedCustomer?.milkSchedule?.morning,
        selectedCustomer?.milkSchedule?.evening,
    ])

    function selectCustomer(customer) {
        setSelectedCustomerId(customerId(customer))
        setSelectedCustomer(customer)
        setEntryPage(1)
        setEntryDateFilter('')
        setShowCreateForm(false)
        setFormError('')
        setSuccessMessage('')
    }

    function backToCustomers() {
        setSelectedCustomerId('')
        setSelectedCustomer(null)
        setEntries([])
        setShowCreateForm(false)
        setDialogMode('')
        setFormError('')
        setSuccessMessage('')
    }

    function openCreateForm() {
        setCreateForm({
            deliveryDate: today,
            session: 'MORNING',
            quantity: '',
            pricePerLitre: '80',
        })
        setExistingSessions([])
        setSessionCheckError('')
        setFormError('')
        setShowCreateForm(true)
    }

    async function createEntry(event) {
        event.preventDefault()
        setFormError('')

        if (!selectedCustomerId) {
            setFormError('Select a customer first.')
            return
        }

        if (!createForm.deliveryDate || createForm.deliveryDate > today) {
            setFormError('Select a valid delivery date. Future dates are not allowed.')
            return
        }

        if (sessionCheckLoading || sessionCheckError) {
            setFormError(sessionCheckError || 'Wait while existing sessions are checked.')
            return
        }

        if (!createForm.session || !availableSessions.includes(createForm.session)) {
            setFormError('Both sessions already have entries for this date.')
            return
        }

        if (
            createForm.quantity &&
            !QUANTITIES.includes(Number(createForm.quantity))
        ) {
            setFormError('Select a valid milk quantity.')
            return
        }

        const payload = {
            customerId: selectedCustomerId,
            deliveryDate: createForm.deliveryDate,
            session: createForm.session,
            pricePerLitre: Number(createForm.pricePerLitre),
        }

        if (createForm.quantity !== '') {
            payload.quantity = Number(createForm.quantity)
        }

        if (actionLock.current) return
        actionLock.current = true
        setSubmitting(true)

        try {
            await api.post('/admin/milk-entries', payload)
            setShowCreateForm(false)
            setEntryPage(1)
            setEntryDateFilter('')
            setSuccessMessage('Milk entry created successfully.')
            toast.success('Milk entry created successfully.')
            setRefreshKey((value) => value + 1)
        } catch (error) {
            setFormError(getError(error, 'Unable to create milk entry.'))
            toast.error(getError(error, 'Unable to create milk entry.'))
        } finally {
            actionLock.current = false
            setSubmitting(false)
        }
    }

    function openEdit(entry) {
        setActiveEntry(entry)
        setEditForm({
            deliveryDate: entry.deliveryDate
                ? new Date(entry.deliveryDate).toISOString().slice(0, 10)
                : today,
            session: entry.session || 'MORNING',
            quantity: String(entry.quantity ?? 1),
            pricePerLitre: String(entry.pricePerLitre ?? 80),
            reason: '',
        })
        setFormError('')
        setDialogMode('edit')
    }

    function openDelete(entry) {
        setActiveEntry(entry)
        setDeleteReason('')
        setFormError('')
        setDialogMode('delete')
    }

    function closeDialog() {
        if (submitting) return
        setDialogMode('')
        setActiveEntry(null)
        setFormError('')
    }

    async function updateEntry(event) {
        event.preventDefault()
        setFormError('')

        if (!editForm.reason.trim()) {
            setFormError('A correction reason is required.')
            return
        }

        if (editForm.deliveryDate > today) {
            setFormError('Future delivery dates are not allowed.')
            return
        }

        if (actionLock.current) return
        actionLock.current = true
        setSubmitting(true)

        try {
            await api.patch(`/admin/milk-entries/${activeEntry._id}`, {
                deliveryDate: editForm.deliveryDate,
                session: editForm.session,
                quantity: Number(editForm.quantity),
                pricePerLitre: Number(editForm.pricePerLitre),
                reason: editForm.reason.trim(),
            })

            setDialogMode('')
            setActiveEntry(null)
            setSuccessMessage('Milk entry corrected successfully.')
            toast.success('Milk entry corrected successfully.')
            setRefreshKey((value) => value + 1)
        } catch (error) {
            setFormError(getError(error, 'Unable to correct milk entry.'))
            toast.error(getError(error, 'Unable to correct milk entry.'))
        } finally {
            actionLock.current = false
            setSubmitting(false)
        }
    }

    async function deleteEntry(event) {
        event.preventDefault()
        setFormError('')

        if (!deleteReason.trim()) {
            setFormError('A deletion reason is required.')
            return
        }

        if (actionLock.current) return
        actionLock.current = true
        setSubmitting(true)

        try {
            await api.delete(`/admin/milk-entries/${activeEntry._id}`, {
                data: { reason: deleteReason.trim() },
            })

            setDialogMode('')
            setActiveEntry(null)
            setSuccessMessage('Milk entry deleted. The record is retained.')
            toast.success('Milk entry deleted. The record is retained.')
            setRefreshKey((value) => value + 1)
        } catch (error) {
            setFormError(getError(error, 'Unable to delete milk entry.'))
            toast.error(getError(error, 'Unable to delete milk entry.'))
        } finally {
            actionLock.current = false
            setSubmitting(false)
        }
    }

    return (
        <div className="milk-entries-page">
            {!selectedCustomerId ? (
                <>
                    <header className="milk-page-header">
                        <div>
                            <div className="milk-page-eyebrow">DAILY OPERATIONS</div>
                            <h1>Milk Entries</h1>
                            <p>Select a customer to view their milk delivery records.</p>
                        </div>
                        <button
                            type="button"
                            className="milk-icon-button"
                            title="Refresh customers"
                            onClick={() => setRefreshKey((value) => value + 1)}
                            disabled={customersLoading}
                        >
                            <RefreshCw size={18} />
                        </button>
                    </header>

                    <section className="milk-customer-directory">
                        <div className="milk-directory-heading">
                            <div>
                                <h2>Customer Directory</h2>
                                <p>
                                    {filteredCustomers.length} of {customers.length} customers
                                </p>
                            </div>
                            <div className="milk-directory-count">
                                <Users size={18} />
                                {customers.length}
                            </div>
                        </div>

                        <div className="milk-directory-filters">
                            <label className="milk-directory-search">
                                <Search size={18} />
                                <input
                                    type="search"
                                    placeholder="Search customer name or mobile number..."
                                    value={search}
                                    onChange={(event) => setSearch(event.target.value)}
                                />
                                {search && (
                                    <button type="button" onClick={() => setSearch('')} aria-label="Clear search">
                                        <X size={16} />
                                    </button>
                                )}
                            </label>

                            <select
                                className="milk-status-filter"
                                value={statusFilter}
                                onChange={(event) => setStatusFilter(event.target.value)}
                                aria-label="Filter customers by status"
                            >
                                <option value="ALL">All statuses</option>
                                <option value="ACTIVE">Active</option>
                                <option value="INACTIVE">Inactive</option>
                            </select>
                        </div>

                        {customersError && (
                            <div className="milk-inline-error">
                                <AlertCircle size={17} />
                                {customersError}
                                <button type="button" onClick={() => setRefreshKey((value) => value + 1)}>
                                    Retry
                                </button>
                            </div>
                        )}

                        {customersLoading ? (
                            <div className="milk-directory-state">
                                <RefreshCw className="milk-spinning" size={22} />
                                Loading customers...
                            </div>
                        ) : filteredCustomers.length === 0 ? (
                            <div className="milk-directory-state">
                                <Users size={30} />
                                <strong>No customers found</strong>
                                <span>Try a different name, mobile number or status filter.</span>
                            </div>
                        ) : (
                            <div className="milk-customer-grid">
                                {filteredCustomers.map((customer) => (
                                    <button
                                        type="button"
                                        className="milk-customer-card"
                                        key={customerId(customer)}
                                        onClick={() => selectCustomer(customer)}
                                    >
                                        <div className="milk-customer-card-top">
                                            <span className="milk-customer-avatar">
                                                {customerName(customer).charAt(0).toUpperCase()}
                                            </span>
                                            <span
                                                className={`milk-customer-status ${String(customer.status).toUpperCase() === 'ACTIVE'
                                                        ? 'active'
                                                        : 'inactive'
                                                    }`}
                                            >
                                                {customer.status || 'UNKNOWN'}
                                            </span>
                                        </div>

                                        <strong className="milk-directory-name">
                                            {customerName(customer)}
                                        </strong>
                                        <span className="milk-directory-mobile">
                                            {customer.mobile || 'No mobile number'}
                                        </span>

                                        <div className="milk-customer-schedule">
                                            <span>
                                                <Droplets size={14} />
                                                Morning: {customer.milkSchedule?.morning ?? '—'} L
                                            </span>
                                            <span>
                                                <Droplets size={14} />
                                                Evening: {customer.milkSchedule?.evening ?? '—'} L
                                            </span>
                                        </div>

                                        <span className="milk-view-customer">
                                            View milk records <ChevronRight size={16} />
                                        </span>
                                    </button>
                                ))}
                            </div>
                        )}
                    </section>
                </>
            ) : (
                <>
                    <header className="milk-page-header milk-profile-page-header">
                        <div>
                            <button
                                type="button"
                                className="milk-back-button"
                                onClick={backToCustomers}
                            >
                                <ArrowLeft size={17} />
                                Back to customers
                            </button>
                            <div className="milk-page-eyebrow">CUSTOMER MILK MANAGEMENT</div>
                            <h1>{customerName(selectedCustomer)}</h1>
                            <p>
                                {selectedCustomer?.mobile || 'Loading mobile number...'}
                                {selectedCustomer?.status && (
                                    <span className={`milk-customer-status inline-status ${String(selectedCustomer.status).toUpperCase() === 'ACTIVE'
                                            ? 'active'
                                            : 'inactive'
                                        }`}>
                                        {selectedCustomer.status}
                                    </span>
                                )}
                            </p>
                        </div>

                        <button
                            type="button"
                            className="milk-primary-button"
                            onClick={openCreateForm}
                        >
                            <Plus size={18} />
                            Add Milk Entry
                        </button>
                    </header>

                    <section className="milk-profile-summary">
                        <div className="milk-profile-info">
                            <span className="milk-profile-avatar">
                                {customerName(selectedCustomer).charAt(0).toUpperCase()}
                            </span>
                            <div>
                                <span className="milk-profile-label">SELECTED CUSTOMER</span>
                                <h2>{customerName(selectedCustomer)}</h2>
                                <p>{selectedCustomer?.mobile || '—'}</p>
                            </div>
                        </div>

                        <div className="milk-schedule-info">
                            <div>
                                <span>Morning schedule</span>
                                <strong>{selectedSchedule.morning ?? 'Not set'}{selectedSchedule.morning != null ? ' L' : ''}</strong>
                            </div>
                            <div>
                                <span>Evening schedule</span>
                                <strong>{selectedSchedule.evening ?? 'Not set'}{selectedSchedule.evening != null ? ' L' : ''}</strong>
                            </div>
                        </div>
                    </section>

                    {successMessage && (
                        <div className="milk-alert milk-alert-success">
                            <CheckCircle2 size={18} />
                            <span>{successMessage}</span>
                            <button type="button" onClick={() => setSuccessMessage('')} aria-label="Dismiss">
                                <X size={17} />
                            </button>
                        </div>
                    )}

                    <section className="milk-stats-grid">
                        <div className="milk-stat-card morning">
                            <div className="milk-stat-icon"><Droplets size={21} /></div>
                            <div>
                                <p>Morning quantity on this page</p>
                                <h3>{customerStats.morning.toFixed(2)}<span>L</span></h3>
                            </div>
                        </div>
                        <div className="milk-stat-card evening">
                            <div className="milk-stat-icon"><Droplets size={21} /></div>
                            <div>
                                <p>Evening quantity on this page</p>
                                <h3>{customerStats.evening.toFixed(2)}<span>L</span></h3>
                            </div>
                        </div>
                        <div className="milk-stat-card total">
                            <div className="milk-stat-icon"><ClipboardList size={21} /></div>
                            <div>
                                <p>Total quantity on this page</p>
                                <h3>{customerStats.total.toFixed(2)}<span>L</span></h3>
                            </div>
                        </div>
                        <div className="milk-stat-card customers">
                            <div className="milk-stat-icon"><CalendarDays size={21} /></div>
                            <div>
                                <p>Total matching entries</p>
                                <h3>{entryPagination.totalEntries}<span>records</span></h3>
                            </div>
                        </div>
                    </section>


                    {showCreateForm && (
                        <div
                            className="milk-dialog-backdrop"
                            onMouseDown={(event) => {
                                if (event.target === event.currentTarget && !submitting) {
                                    setShowCreateForm(false)
                                    setFormError('')
                                }
                            }}
                        >
                            <section
                                className="milk-dialog milk-create-dialog"
                                role="dialog"
                                aria-modal="true"
                                aria-labelledby="create-milk-title"
                            >
                                <div className="milk-dialog-header">
                                    <div>
                                        <h2 id="create-milk-title">Add Milk Entry</h2>
                                        <p>
                                            Recording delivery for {customerName(selectedCustomer)}.
                                        </p>
                                    </div>

                                    <button
                                        type="button"
                                        className="milk-icon-button"
                                        onClick={() => {
                                            setShowCreateForm(false)
                                            setFormError('')
                                        }}
                                        disabled={submitting}
                                        aria-label="Close form"
                                    >
                                        <X size={19} />
                                    </button>
                                </div>

                                <form onSubmit={createEntry}>
                                    <div className="milk-form-grid">
                                        <label className="milk-field">
                                            <span>Customer</span>
                                            <input
                                                value={customerName(selectedCustomer)}
                                                disabled
                                            />
                                        </label>

                                        <label className="milk-field">
                                            <span>Mobile number</span>
                                            <input
                                                value={selectedCustomer?.mobile || ''}
                                                disabled
                                            />
                                        </label>

                                        <label className="milk-field">
                                            <span>Delivery date *</span>
                                            <input
                                                type="date"
                                                value={createForm.deliveryDate}
                                                max={today}
                                                onChange={(event) => setCreateForm((previous) => ({
                                                    ...previous,
                                                    deliveryDate: event.target.value,
                                                }))}
                                                required
                                            />
                                        </label>

                                        <label className="milk-field">
                                            <span>Session *</span>
                                            <select
                                                value={createForm.session}
                                                disabled={sessionCheckLoading || availableSessions.length === 0 || Boolean(sessionCheckError)}
                                                onChange={(event) => {
                                                    const session = event.target.value
                                                    const scheduled = selectedSchedule[session.toLowerCase()]

                                                    setCreateForm((previous) => ({
                                                        ...previous,
                                                        session,
                                                        quantity: scheduled != null ? String(scheduled) : '',
                                                    }))
                                                }}
                                            >
                                                {sessionCheckLoading && (
                                                    <option value="">Checking available sessions...</option>
                                                )}
                                                {!sessionCheckLoading && availableSessions.length === 0 && (
                                                    <option value="">Both sessions already recorded</option>
                                                )}
                                                {availableSessions.map((session) => (
                                                    <option key={session} value={session}>
                                                        {session === 'MORNING' ? 'Morning' : 'Evening'}
                                                    </option>
                                                ))}
                                            </select>
                                            {sessionCheckError && (
                                                <small className="milk-field-error">{sessionCheckError}</small>
                                            )}
                                            {!sessionCheckLoading && !sessionCheckError && availableSessions.length === 0 && (
                                                <small>Both Morning and Evening entries already exist for this date.</small>
                                            )}
                                        </label>

                                        <label className="milk-field">
                                            <span>Quantity</span>
                                            <select
                                                value={createForm.quantity}
                                                onChange={(event) => setCreateForm((previous) => ({
                                                    ...previous,
                                                    quantity: event.target.value,
                                                }))}
                                            >
                                                <option value="">Use customer schedule</option>
                                                {QUANTITIES.map((quantity) => (
                                                    <option key={quantity} value={quantity}>
                                                        {quantity} L
                                                    </option>
                                                ))}
                                            </select>
                                            <small>
                                                Leave blank to use the saved session schedule.
                                            </small>
                                        </label>

                                        <label className="milk-field">
                                            <span>Price per litre *</span>
                                            <select
                                                value={createForm.pricePerLitre}
                                                onChange={(event) => setCreateForm((previous) => ({
                                                    ...previous,
                                                    pricePerLitre: event.target.value,
                                                }))}
                                            >
                                                {PRICES.map((price) => (
                                                    <option key={price} value={price}>
                                                        ₹{price} / litre
                                                    </option>
                                                ))}
                                            </select>
                                        </label>
                                    </div>

                                    {formError && (
                                        <div className="milk-inline-error">
                                            <AlertCircle size={17} />
                                            {formError}
                                        </div>
                                    )}

                                    <div className="milk-dialog-actions">
                                        <button
                                            type="button"
                                            className="milk-secondary-button"
                                            onClick={() => {
                                                setShowCreateForm(false)
                                                setFormError('')
                                            }}
                                            disabled={submitting}
                                        >
                                            Cancel
                                        </button>

                                        <button
                                            type="submit"
                                            className="milk-primary-button"
                                            disabled={
                                                submitting ||
                                                sessionCheckLoading ||
                                                Boolean(sessionCheckError) ||
                                                availableSessions.length === 0
                                            }
                                        >
                                            {submitting ? <><LoaderCircle size={16} className="milk-action-spinner" /> Saving milk entry...</> : 'Save Milk Entry'}
                                        </button>
                                    </div>
                                </form>
                            </section>
                        </div>
                    )}


                    <section className="milk-panel">
                        <div className="milk-panel-heading milk-list-heading">
                            <div>
                                <h2>Recent Milk Entries</h2>
                                <p>
                                    {entryPagination.totalEntries} records for {customerName(selectedCustomer)}
                                </p>
                            </div>
                            <button
                                type="button"
                                className="milk-icon-button"
                                title="Refresh entries"
                                onClick={() => setRefreshKey((value) => value + 1)}
                                disabled={entriesLoading}
                            >
                                <RefreshCw size={17} />
                            </button>
                        </div>

                        <div className="milk-filter-bar">
                            <label className="milk-filter-field">
                                <CalendarDays size={17} />
                                <input
                                    type="date"
                                    max={today}
                                    value={entryDateFilter}
                                    onChange={(event) => {
                                        setEntryDateFilter(event.target.value)
                                        setEntryPage(1)
                                    }}
                                />
                            </label>
                            <button
                                type="button"
                                className="milk-reset-button"
                                onClick={() => {
                                    setEntryDateFilter('')
                                    setEntryPage(1)
                                }}
                            >
                                Clear date filter
                            </button>
                        </div>

                        {entriesError && (
                            <div className="milk-alert milk-alert-error">
                                <AlertCircle size={18} />
                                <span>{entriesError}</span>
                                <button type="button" onClick={() => setRefreshKey((value) => value + 1)}>
                                    Retry
                                </button>
                            </div>
                        )}

                        <div className="milk-table-wrap">
                            <table className="milk-table">
                                <thead>
                                    <tr>
                                        <th>Delivery date</th>
                                        <th>Session</th>
                                        <th>Quantity</th>
                                        <th>Rate / litre</th>
                                        <th>Amount</th>
                                        <th>Actions</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {entriesLoading ? (
                                        <tr>
                                            <td colSpan="6" className="milk-table-state">
                                                <RefreshCw size={20} className="milk-spinning" />
                                                Loading milk entries...
                                            </td>
                                        </tr>
                                    ) : entries.length === 0 ? (
                                        <tr>
                                            <td colSpan="6" className="milk-table-state">
                                                <div className="milk-empty-state">
                                                    <Droplets size={30} />
                                                    <strong>No milk entries found</strong>
                                                    <span>
                                                        Add the first milk entry for this customer.
                                                    </span>
                                                </div>
                                            </td>
                                        </tr>
                                    ) : (
                                        entries.map((entry) => (
                                            <tr key={entry._id}>
                                                <td>{formatDate(entry.deliveryDate)}</td>
                                                <td>
                                                    <span className={`milk-session-badge ${entry.session === 'MORNING'
                                                            ? 'session-morning'
                                                            : 'session-evening'
                                                        }`}>
                                                        {entry.session === 'MORNING' ? 'Morning' : 'Evening'}
                                                    </span>
                                                </td>
                                                <td className="milk-quantity-cell">
                                                    {Number(entry.quantity).toFixed(2)} L
                                                </td>
                                                <td>{money(entry.pricePerLitre)}</td>
                                                <td className="milk-amount-cell">{money(entry.amount)}</td>
                                                <td>
                                                    <div className="milk-row-actions">
                                                        {entry.correctionHistory?.length > 0 && (
                                                            <button
                                                                type="button"
                                                                className="milk-action-button history"
                                                                title="View correction history"
                                                                onClick={() => setHistoryEntry(entry)}
                                                            >
                                                                <History size={16} />
                                                            </button>
                                                        )}
                                                        <button
                                                            type="button"
                                                            className="milk-action-button edit"
                                                            title="Correct entry"
                                                            onClick={() => openEdit(entry)}
                                                        >
                                                            <Pencil size={16} />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className="milk-action-button delete"
                                                            title="Delete entry"
                                                            onClick={() => openDelete(entry)}
                                                        >
                                                            <Trash2 size={16} />
                                                        </button>
                                                    </div>
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>

                        <div className="milk-pagination">
                            <span>
                                Page {entryPagination.currentPage} of {entryPagination.totalPages}
                            </span>
                            <div>
                                <button
                                    type="button"
                                    className="milk-page-button"
                                    disabled={entriesLoading || entryPage <= 1}
                                    onClick={() => setEntryPage((value) => Math.max(1, value - 1))}
                                    aria-label="Previous page"
                                >
                                    <ChevronLeft size={18} />
                                </button>
                                <button
                                    type="button"
                                    className="milk-page-button"
                                    disabled={entriesLoading || entryPage >= entryPagination.totalPages}
                                    onClick={() => setEntryPage((value) => value + 1)}
                                    aria-label="Next page"
                                >
                                    <ChevronRight size={18} />
                                </button>
                            </div>
                        </div>
                    </section>
                </>
            )}

            {historyEntry && (
                <div
                    className="milk-dialog-backdrop"
                    onMouseDown={(event) => {
                        if (event.target === event.currentTarget) {
                            setHistoryEntry(null)
                        }
                    }}
                >
                    <section
                        className="milk-dialog milk-history-dialog"
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="milk-history-title"
                    >
                        <div className="milk-dialog-header">
                            <div>
                                <h2 id="milk-history-title">Correction History</h2>
                                <p>
                                    {customerName(selectedCustomer)} · {formatDate(historyEntry.deliveryDate)}
                                </p>
                            </div>
                            <button
                                type="button"
                                className="milk-icon-button"
                                onClick={() => setHistoryEntry(null)}
                                aria-label="Close history"
                            >
                                <X size={19} />
                            </button>
                        </div>

                        <div className="milk-history-list">
                            {[...historyEntry.correctionHistory].reverse().map((record, index) => (
                                <article
                                    className="milk-history-record"
                                    key={`${record.changedAt || 'correction'}-${index}`}
                                >
                                    <div className="milk-history-record-heading">
                                        <strong>Correction {historyEntry.correctionHistory.length - index}</strong>
                                        <span>
                                            {record.changedAt
                                                ? new Date(record.changedAt).toLocaleString('en-IN')
                                                : 'Time unavailable'}
                                        </span>
                                    </div>

                                    <div className="milk-history-values">
                                        <div>
                                            <span>Previous values</span>
                                            <p>
                                                {record.oldValues?.quantity ?? '—'} L · {record.oldValues?.session ?? '—'}
                                            </p>
                                            <p>
                                                ₹{record.oldValues?.pricePerLitre ?? '—'} / L
                                                {' · '}Amount ₹{record.oldValues?.amount ?? '—'}
                                            </p>
                                        </div>

                                        <div>
                                            <span>Updated values</span>
                                            <p>
                                                {record.newValues?.quantity ?? '—'} L · {record.newValues?.session ?? '—'}
                                            </p>
                                            <p>
                                                ₹{record.newValues?.pricePerLitre ?? '—'} / L
                                                {' · '}Amount ₹{record.newValues?.amount ?? '—'}
                                            </p>
                                        </div>
                                    </div>

                                    <div className="milk-history-reason">
                                        <span>Correction reason</span>
                                        <p>{record.reason || 'No reason recorded'}</p>
                                    </div>

                                    <div className="milk-history-meta">
                                        <span>
                                            Changed by: {
                                                record.changedBy?.fullName ||
                                                record.changedBy?.name ||
                                                'Admin'
                                            }
                                        </span>
                                    </div>
                                </article>
                            ))}
                        </div>
                    </section>
                </div>
            )}

            {dialogMode && activeEntry && (
                <div className="milk-dialog-backdrop" onMouseDown={closeDialog}>
                    <section
                        className="milk-dialog"
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="milk-dialog-title"
                        onMouseDown={(event) => event.stopPropagation()}
                    >
                        <div className="milk-dialog-header">
                            <div>
                                <h2 id="milk-dialog-title">
                                    {dialogMode === 'edit' ? 'Correct Milk Entry' : 'Delete Milk Entry'}
                                </h2>
                                <p>{customerName(selectedCustomer)} · {formatDate(activeEntry.deliveryDate)}</p>
                            </div>
                            <button
                                type="button"
                                className="milk-icon-button"
                                onClick={closeDialog}
                                disabled={submitting}
                                aria-label="Close dialog"
                            >
                                <X size={19} />
                            </button>
                        </div>

                        {dialogMode === 'edit' ? (
                            <form onSubmit={updateEntry}>
                                <div className="milk-dialog-form-grid">
                                    <label className="milk-field">
                                        <span>Delivery date *</span>
                                        <input
                                            type="date"
                                            max={today}
                                            value={editForm.deliveryDate}
                                            onChange={(event) => setEditForm((previous) => ({
                                                ...previous,
                                                deliveryDate: event.target.value,
                                            }))}
                                            required
                                        />
                                    </label>
                                    <label className="milk-field">
                                        <span>Session *</span>
                                        <select
                                            value={editForm.session}
                                            onChange={(event) => setEditForm((previous) => ({
                                                ...previous,
                                                session: event.target.value,
                                            }))}
                                        >
                                            <option value="MORNING">Morning</option>
                                            <option value="EVENING">Evening</option>
                                        </select>
                                    </label>
                                    <label className="milk-field">
                                        <span>Quantity *</span>
                                        <select
                                            value={editForm.quantity}
                                            onChange={(event) => setEditForm((previous) => ({
                                                ...previous,
                                                quantity: event.target.value,
                                            }))}
                                        >
                                            {QUANTITIES.map((quantity) => (
                                                <option key={quantity} value={quantity}>{quantity} L</option>
                                            ))}
                                        </select>
                                    </label>
                                    <label className="milk-field">
                                        <span>Price per litre *</span>
                                        <select
                                            value={editForm.pricePerLitre}
                                            onChange={(event) => setEditForm((previous) => ({
                                                ...previous,
                                                pricePerLitre: event.target.value,
                                            }))}
                                        >
                                            {PRICES.map((price) => (
                                                <option key={price} value={price}>₹{price}</option>
                                            ))}
                                        </select>
                                    </label>
                                </div>

                                <label className="milk-field milk-reason-field">
                                    <span>Correction reason *</span>
                                    <textarea
                                        rows={3}
                                        maxLength={500}
                                        value={editForm.reason}
                                        onChange={(event) => setEditForm((previous) => ({
                                            ...previous,
                                            reason: event.target.value,
                                        }))}
                                        placeholder="Explain why this entry is being corrected..."
                                        required
                                    />
                                </label>

                                {formError && <div className="milk-inline-error"><AlertCircle size={17} />{formError}</div>}

                                <div className="milk-dialog-actions">
                                    <button type="button" className="milk-secondary-button" onClick={closeDialog} disabled={submitting}>Cancel</button>
                                    <button type="submit" className="milk-primary-button" disabled={submitting}>
                                        {submitting ? <><LoaderCircle size={16} className="milk-action-spinner" /> Saving correction...</> : 'Save Correction'}
                                    </button>
                                </div>
                            </form>
                        ) : (
                            <form onSubmit={deleteEntry}>
                                <div className="milk-delete-warning">
                                    <AlertCircle size={20} />
                                    <p>This entry will be soft-deleted and excluded from normal records. The backend retains it.</p>
                                </div>
                                <label className="milk-field milk-reason-field">
                                    <span>Deletion reason *</span>
                                    <textarea
                                        rows={3}
                                        maxLength={500}
                                        value={deleteReason}
                                        onChange={(event) => setDeleteReason(event.target.value)}
                                        placeholder="Explain why this entry is being deleted..."
                                        required
                                    />
                                </label>

                                {formError && <div className="milk-inline-error"><AlertCircle size={17} />{formError}</div>}

                                <div className="milk-dialog-actions">
                                    <button type="button" className="milk-secondary-button" onClick={closeDialog} disabled={submitting}>Cancel</button>
                                    <button type="submit" className="milk-danger-button" disabled={submitting}>
                                        {submitting ? <><LoaderCircle size={16} className="milk-action-spinner" /> Deleting entry...</> : 'Delete Entry'}
                                    </button>
                                </div>
                            </form>
                        )}
                    </section>
                </div>
            )}
        </div>
    )
}

export default MilkEntries
