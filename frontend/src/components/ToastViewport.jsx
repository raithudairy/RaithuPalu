import { useEffect } from 'react'
import { AlertCircle, CheckCircle2, Info, TriangleAlert, X } from 'lucide-react'
import './ToastViewport.css'

const toastConfig = {
  success: { Icon: CheckCircle2, label: 'Success' },
  error: { Icon: AlertCircle, label: 'Error' },
  warning: { Icon: TriangleAlert, label: 'Warning' },
  info: { Icon: Info, label: 'Information' },
}

export default function ToastViewport({ toast, onDismiss }) {
  useEffect(() => {
    if (!toast) return undefined
    const timer = window.setTimeout(onDismiss, 3500)
    return () => window.clearTimeout(timer)
  }, [toast, onDismiss])

  if (!toast) return null
  const config = toastConfig[toast.type] || toastConfig.info
  const Icon = config.Icon

  return (
    <div className="toast-viewport" aria-live="polite" aria-atomic="true">
      <div className={`global-toast toast-${toast.type}`} role={toast.type === 'error' ? 'alert' : 'status'}>
        <Icon className="global-toast-icon" size={20} aria-hidden="true" />
        <div className="global-toast-content">
          <strong>{config.label}</strong>
          <span>{toast.message}</span>
        </div>
        <button type="button" className="global-toast-close" onClick={onDismiss} aria-label="Dismiss notification">
          <X size={17} />
        </button>
      </div>
    </div>
  )
}
