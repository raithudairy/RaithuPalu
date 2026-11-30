import { Navigate, Outlet } from 'react-router-dom'
import { useAuth } from "../context/useAuth.js";

export default function ProtectedRoute({ allowedRoles }) {
  const { user, isAuthenticated } = useAuth()

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return (
      <Navigate
        to={user.role === 'ADMIN' ? '/admin/dashboard' : '/customer/dashboard'}
        replace
      />
    )
  }

  return <Outlet />
}