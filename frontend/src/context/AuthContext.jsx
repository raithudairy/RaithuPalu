import { useCallback, useMemo, useState } from 'react'
import AuthContext from './AuthContext'
import api from '../services/api'

const TOKEN_KEY = 'raithu_palu_token'
const USER_KEY = 'raithu_palu_user'

function getStoredUser() {
  try {
    const user = sessionStorage.getItem(USER_KEY)
    return user ? JSON.parse(user) : null
  } catch {
    sessionStorage.removeItem(USER_KEY)
    sessionStorage.removeItem(TOKEN_KEY)
    return null
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(getStoredUser)

  const saveSession = useCallback((data) => {
    if (!data?.token || !data?.user) {
      throw new Error('Invalid authentication response from server.')
    }

    sessionStorage.setItem(TOKEN_KEY, data.token)
    sessionStorage.setItem(USER_KEY, JSON.stringify(data.user))
    setUser(data.user)
  }, [])

  const login = useCallback(async (credentials) => {
    const response = await api.post('/auth/login', credentials)
    saveSession(response.data)
    return response.data.user
  }, [saveSession])

  const register = useCallback(async (details) => {
    const response = await api.post('/auth/register', details)
    saveSession(response.data)
    return response.data.user
  }, [saveSession])

  const updateUser = useCallback((nextUser) => {
    if (!nextUser || typeof nextUser !== 'object') return
    const mergedUser = { ...(getStoredUser() || {}), ...nextUser }
    sessionStorage.setItem(USER_KEY, JSON.stringify(mergedUser))
    setUser(mergedUser)
  }, [])

  const logout = useCallback(() => {
    sessionStorage.removeItem(TOKEN_KEY)
    sessionStorage.removeItem(USER_KEY)
    setUser(null)
  }, [])

  const value = useMemo(
    () => ({
      user,
      isAuthenticated: Boolean(user),
      login,
      register,
      updateUser,
      logout,
    }),
    [user, login, register, updateUser, logout],
  )

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  )
}