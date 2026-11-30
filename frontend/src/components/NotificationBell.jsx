import { useCallback, useEffect, useRef, useState } from 'react'
import { Bell, CheckCheck, LoaderCircle, Trash2, X } from 'lucide-react'
import api from '../services/api'
import './NotificationBell.css'

const dateText = (value) => {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function NotificationBell() {
  const [open, setOpen] = useState(false)
  const [notifications, setNotifications] = useState([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [loading, setLoading] = useState(false)
  const [busyId, setBusyId] = useState('')
  const [markingAll, setMarkingAll] = useState(false)
  const [error, setError] = useState('')
  const [pushState, setPushState] = useState('checking')
  const [pushBusy, setPushBusy] = useState(false)
  const [pushMessage, setPushMessage] = useState('')
  const rootRef = useRef(null)

  const loadNotifications = useCallback(async (showLoader = false) => {
    if (showLoader) setLoading(true)
    try {
      const response = await api.get('/notifications', {
        params: { page: 1, limit: 20 },
      })
      const result = response.data?.data || {}
      setNotifications(Array.isArray(result.notifications) ? result.notifications : [])
      setUnreadCount(Number(result.unreadCount || 0))
      setError('')
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Unable to load notifications.')
    } finally {
      if (showLoader) setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadNotifications(true)
    const intervalId = window.setInterval(() => loadNotifications(false), 60000)
    return () => window.clearInterval(intervalId)
  }, [loadNotifications])

  useEffect(() => {
    let cancelled = false
    const inspectPushStatus = async () => {
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
        if (!cancelled) setPushState('unsupported')
        return
      }
      try {
        const registration = await navigator.serviceWorker.getRegistration('/')
        const subscription = registration ? await registration.pushManager.getSubscription() : null
        if (!cancelled) {
          if (Notification.permission === 'denied') setPushState('denied')
          else setPushState(subscription ? 'enabled' : 'disabled')
        }
      } catch {
        if (!cancelled) setPushState('disabled')
      }
    }
    inspectPushStatus()
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    if (!open) return undefined
    const handleOutsideClick = (event) => {
      if (rootRef.current && !rootRef.current.contains(event.target)) setOpen(false)
    }
    const handleEscape = (event) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', handleOutsideClick)
    document.addEventListener('keydown', handleEscape)
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [open])

  const markRead = async (notification) => {
    if (notification.readAt || busyId) return
    setBusyId(notification._id)
    try {
      await api.patch(`/notifications/${notification._id}/read`)
      setNotifications((current) => current.map((item) =>
        item._id === notification._id ? { ...item, readAt: new Date().toISOString() } : item
      ))
      setUnreadCount((count) => Math.max(0, count - 1))
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Unable to mark notification as read.')
    } finally {
      setBusyId('')
    }
  }

  const markAllRead = async () => {
    if (markingAll || unreadCount === 0) return
    setMarkingAll(true)
    try {
      await api.patch('/notifications/read-all')
      const readAt = new Date().toISOString()
      setNotifications((current) => current.map((item) => ({ ...item, readAt: item.readAt || readAt })))
      setUnreadCount(0)
      setError('')
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Unable to mark notifications as read.')
    } finally {
      setMarkingAll(false)
    }
  }

  const decodeVapidKey = (base64String) => {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
    const raw = window.atob(base64)
    return Uint8Array.from([...raw].map((character) => character.charCodeAt(0)))
  }

  const enableBrowserPush = async () => {
    if (pushBusy) return
    setPushBusy(true)
    setPushMessage('')
    try {
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
        setPushState('unsupported')
        setPushMessage('This browser does not support push notifications.')
        return
      }

      const permission = await Notification.requestPermission()
      if (permission !== 'granted') {
        setPushState(permission === 'denied' ? 'denied' : 'disabled')
        setPushMessage(
          permission === 'denied'
            ? 'Notifications are blocked in browser settings. Allow them there to enable alerts.'
            : 'Allow notifications in the browser prompt to enable alerts.'
        )
        return
      }

      const keyResponse = await api.get('/notifications/push/public-key')
      const publicKey = keyResponse.data?.data?.publicKey
      if (!publicKey) throw new Error('The server did not provide a push public key.')

      const registration = await navigator.serviceWorker.ready
      let subscription = await registration.pushManager.getSubscription()
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: decodeVapidKey(publicKey),
        })
      }

      await api.post('/notifications/push/subscribe', {
        subscription: subscription.toJSON(),
      })
      setPushState('enabled')
      setPushMessage('Browser alerts are enabled on this device.')
    } catch (requestError) {
      setPushMessage(
        requestError.response?.data?.message ||
        requestError.message ||
        'Unable to enable browser notifications.'
      )
      setPushState('disabled')
    } finally {
      setPushBusy(false)
    }
  }

  const disableBrowserPush = async () => {
    if (pushBusy) return
    setPushBusy(true)
    setPushMessage('')
    try {
      const registration = await navigator.serviceWorker.getRegistration('/')
      const subscription = registration ? await registration.pushManager.getSubscription() : null
      if (subscription) {
        await api.delete('/notifications/push/subscribe', {
          data: { endpoint: subscription.endpoint },
        })
        await subscription.unsubscribe()
      }
      setPushState('disabled')
      setPushMessage('Browser alerts have been disabled on this device.')
    } catch (requestError) {
      setPushMessage(
        requestError.response?.data?.message ||
        requestError.message ||
        'Unable to disable browser notifications.'
      )
    } finally {
      setPushBusy(false)
    }
  }

  const deleteNotification = async (notificationId) => {
    if (busyId) return
    const target = notifications.find((item) => item._id === notificationId)
    setBusyId(notificationId)
    try {
      await api.delete(`/notifications/${notificationId}`)
      setNotifications((current) => current.filter((item) => item._id !== notificationId))
      if (target && !target.readAt) setUnreadCount((count) => Math.max(0, count - 1))
      setError('')
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Unable to delete notification.')
    } finally {
      setBusyId('')
    }
  }

  return (
    <div className="notification-bell-root" ref={rootRef}>
      <button
        type="button"
        className="notification-bell-button"
        aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ''}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => {
          const next = !open
          setOpen(next)
          if (next) loadNotifications(false)
        }}
      >
        <Bell size={19} />
        {unreadCount > 0 && (
          <span className="notification-unread-count">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <section className="notification-panel" role="dialog" aria-label="Notifications">
          <header className="notification-panel-header">
            <div>
              <strong>Notifications</strong>
              <small>{unreadCount} unread</small>
            </div>
            <div className="notification-panel-actions">
              <button
                type="button"
                title="Mark all as read"
                aria-label="Mark all as read"
                disabled={unreadCount === 0 || markingAll}
                onClick={markAllRead}
              >
                {markingAll ? <LoaderCircle className="notification-spin" size={16}/> : <CheckCheck size={17}/>}
              </button>
              <button type="button" title="Close" aria-label="Close notifications" onClick={() => setOpen(false)}>
                <X size={17}/>
              </button>
            </div>
          </header>

          {error && <p className="notification-error" role="alert">{error}</p>}

          <div className="notification-list">
            {loading ? (
              <div className="notification-state"><LoaderCircle className="notification-spin" size={20}/> Loading…</div>
            ) : notifications.length === 0 ? (
              <div className="notification-state">You're all caught up. No notifications yet.</div>
            ) : notifications.map((item) => (
              <article key={item._id} className={`notification-item ${item.readAt ? 'is-read' : 'is-unread'}`}>
                <button
                  type="button"
                  className="notification-item-content"
                  onClick={() => markRead(item)}
                  disabled={Boolean(busyId)}
                >
                  <span className="notification-item-dot" aria-hidden="true"/>
                  <span className="notification-item-copy">
                    <strong>{item.title}</strong>
                    <span>{item.message}</span>
                    <small>{dateText(item.createdAt)}</small>
                  </span>
                </button>
                <button
                  type="button"
                  className="notification-delete"
                  title="Delete notification"
                  aria-label="Delete notification"
                  disabled={Boolean(busyId)}
                  onClick={() => deleteNotification(item._id)}
                >
                  {busyId === item._id ? <LoaderCircle className="notification-spin" size={15}/> : <Trash2 size={15}/>}
                </button>
              </article>
            ))}
          </div>
          <div className="notification-push-controls">
            {pushState === 'enabled' ? (
              <button type="button" onClick={disableBrowserPush} disabled={pushBusy}>
                {pushBusy ? 'Please wait…' : 'Turn off browser alerts'}
              </button>
            ) : (
              <button
                type="button"
                onClick={enableBrowserPush}
                disabled={pushBusy || pushState === 'unsupported'}
              >
                {pushBusy ? 'Please wait…' : 'Enable browser alerts'}
              </button>
            )}
            {pushState === 'denied' && <small>Permission is blocked in browser settings.</small>}
            {pushMessage && <small role="status">{pushMessage}</small>}
          </div>
          <footer className="notification-panel-footer">Notifications are retained for 30 days.</footer>
        </section>
      )}
    </div>
  )
}

export default NotificationBell
