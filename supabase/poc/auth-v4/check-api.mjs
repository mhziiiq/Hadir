// Verify the installed @supabase/supabase-js v2 exposes the APIs the PoC needs.
import { createClient } from '@supabase/supabase-js'
const c = createClient('https://placeholder.supabase.co', 'placeholder-anon')
const admin = c.auth.admin
const names = ['createUser','generateLink','signOut','listUsers','deleteUser','updateUserById']
for (const n of names) console.log('admin.' + n + ':', typeof admin[n])
const cnames = ['verifyOtp','setSession','getUser','refreshSession','signOut','getSession','onAuthStateChange']
for (const n of cnames) console.log('auth.' + n + ':', typeof c.auth[n])
