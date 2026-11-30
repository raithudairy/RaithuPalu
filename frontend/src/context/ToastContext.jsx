import { createContext, useCallback, useContext, useMemo, useState } from 'react'
import ToastViewport from '../components/ToastViewport'

const ToastContext = createContext(null)

export function ToastProvider({ children }) {
  const [toast, setToast] = useState(null)
  const notify = useCallback((type, message) => {
    if (!message) return
    setToast({ id: Date.now(), type, message: String(message) })
  }, [])
  const dismiss = useCallback(() => setToast(null), [])
  const value = useMemo(() => ({
    success: (message) => notify('success', message),
    error: (message) => notify('error', message),
    warning: (message) => notify('warning', message),
    info: (message) => notify('info', message),
    dismiss,
  }), [notify, dismiss])

  return (
    <ToastContext.Provider value={value}>
      {children}
      <ToastViewport toast={toast} onDismiss={dismiss} />
    </ToastContext.Provider>
  )
}

export function useToast() {
  const context = useContext(ToastContext)
  if (!context) throw new Error('useToast must be used inside ToastProvider.')
  return context
}
