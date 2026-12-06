import {
    createContext,
    useContext,
    useEffect,
    useRef,
    useState,
} from 'react'

import { supabase } from './supabase'
import { getAuthorizedProfile } from './authService'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
    const [user, setUser] = useState(null)
    const [loading, setLoading] = useState(true)
    const [authError, setAuthError] = useState('')

    const requestId = useRef(0)
    const signingIn = useRef(false)

    // A failed logout must not silently restore a protected session.
    const blockKey = 'hadir-auth-blocked-v1'
    const blocked = useRef(localStorage.getItem(blockKey) === '1')
    function setBlocked(value) {
        blocked.current = value
        if (value) localStorage.setItem(blockKey, '1')
        else localStorage.removeItem(blockKey)
    }

    useEffect(() => {
        let active = true
        let timer
        async function restoreSession() {
            if (!active || signingIn.current) return
            const id = ++requestId.current
            const current = () => active && id === requestId.current && !signingIn.current
            try {
                if (blocked.current || localStorage.getItem(blockKey) === '1') {
                    if (current()) { setUser(null); setLoading(false) }
                    return
                }
                const { data, error } = await supabase.auth.getSession()
                if (!current()) return
                if (error) throw error
                if (!data.session?.user) { setUser(null); return }
                const profile = await getAuthorizedProfile(data.session.user.id)
                if (current()) { setUser(profile); setAuthError('') }
            } catch {
                if (current()) {
                    setUser(null)
                    setAuthError('Unable to verify your session. Please sign in again.')
                }
            } finally {
                if (current()) setLoading(false)
            }
        }
        const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
            if (!active || signingIn.current) return
            if (event === 'SIGNED_OUT') {
                ++requestId.current
                clearTimeout(timer)
                setUser(null)
                setLoading(false)
                return
            }
            // Hide old account data immediately if the session identity changes.
            if (event === 'SIGNED_IN') {
                setUser(previous => previous?.user_id === session?.user?.id ? previous : null)
            }
            clearTimeout(timer)
            timer = setTimeout(restoreSession, 0)
        })
        function handleStorage(event) {
            if (event.key === blockKey && event.newValue === '1') {
                ++requestId.current
                setUser(null)
                setLoading(false)
            }
        }
        restoreSession()
        window.addEventListener('focus', restoreSession)
        window.addEventListener('storage', handleStorage)
        return () => {
            active = false
            ++requestId.current
            clearTimeout(timer)
            subscription.unsubscribe()
            window.removeEventListener('focus', restoreSession)
            window.removeEventListener('storage', handleStorage)
        }
    }, [])

    async function authenticate(action, role) {
        if (signingIn.current) throw new Error('Authentication is already in progress.')
        signingIn.current = true
        ++requestId.current
        setLoading(true)
        setUser(null)
        setAuthError('')
        try {
            setBlocked(true)
            const session = await action()
            const profile = await getAuthorizedProfile(session.user.id)
            if (profile.role !== role) throw new Error('This account cannot use this sign-in method.')
            setBlocked(false)
            setUser(profile)
            return profile
        } catch (error) {
            try { await supabase.auth.signOut({ scope: 'local' }) } catch { /* UI stays blocked */ }
            setUser(null)
            setAuthError(error.message)
            throw error
        } finally {
            signingIn.current = false
            setLoading(false)
        }
    }

    async function signInWithEmail(email, password) {
        return authenticate(async () => {
            const { data, error } =
                await supabase.auth.signInWithPassword({
                    email: email.trim(),
                    password,
                })

            if (error || !data.session) {
                throw new Error(
                    'Unable to sign in. Check your credentials and try again.'
                )
            }

            return data.session
        }, 'admin')
    }

    async function activateAccount(inputCode) {
        return authenticate(async () => {
            const code = inputCode
                .toUpperCase()
                .replace(/[\s-]/g, '')
                .replace(/O/g, '0')
                .replace(/[IL]/g, '1')

            if (!/^[0-9A-HJKMNP-TV-Z]{8}$/.test(code)) {
                throw new Error(
                    'Enter a valid 8-character activation code.'
                )
            }

            const response = await fetch(
                `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/redeem-activation-code`,
                {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
                    },
                    body: JSON.stringify({ code }),
                }
            )

            if (response.status === 401) {
                throw new Error(
                    'Invalid or expired activation code.'
                )
            }

            if (response.status === 429) {
                throw new Error(
                    'Too many attempts. Please try again later.'
                )
            }

            if (!response.ok) {
                throw new Error(
                    'Activation is unavailable. Contact your administrator if the problem persists.'
                )
            }

            const tokens = await response.json()

            const { data, error } =
                await supabase.auth.setSession({
                    access_token: tokens.access_token,
                    refresh_token: tokens.refresh_token,
                })

            if (error || !data.session) {
                throw new Error(
                    'Unable to establish your session. Contact your administrator for a new code.'
                )
            }

            return data.session
        }, 'employee')
    }

    async function signOut() {
        if (signingIn.current) return
        signingIn.current = true
        ++requestId.current
        setUser(null)
        setLoading(true)

        try {
            setBlocked(true)
            const { error } = await supabase.auth.signOut({
                scope: 'local',
            })

            if (error) {
                throw new Error(
                    'Server sign-out could not be confirmed. Protected access is blocked on this browser.'
                )
            }

            setAuthError('')
        } catch (error) {
            setAuthError(error.message)
            throw error
        } finally {
            signingIn.current = false
            setLoading(false)
        }
    }

    const value = {
        user,
        loading,
        authError,
        isAuthed: !!user,
        isAdmin: user?.role === 'admin',
        department: user?.department,
        departmentId: user?.department_id,
        signInWithEmail,
        activateAccount,
        signOut,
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
