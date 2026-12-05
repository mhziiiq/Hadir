
import { createContext, useContext, useEffect, useState } from 'react'
import * as api from './api'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => api.getSession())

  useEffect(() => {
    const onStorage = () => setUser(api.getSession())

    window.addEventListener('storage', onStorage)

    return () =>
      window.removeEventListener('storage', onStorage)
  }, [])

  const value = {
    user,
    isAuthed: !!user,
    isAdmin: user?.role === 'admin',
    department: user?.department,

    async signInWithEmail(email) {
      const u = api.requestMagicLink(email)
      setUser(u)
      return u
    },

    async activateAccount(code) {
      const u = api.redeemActivationCode(code)
      setUser(u)
      return u
    },

    signOut() {
      api.signOut()
      setUser(null)
    },
  }

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  return useContext(AuthContext)
}
