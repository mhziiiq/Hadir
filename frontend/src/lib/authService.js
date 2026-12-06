
import { supabase } from './supabase'

export async function getAuthorizedProfile(userId) {
    if (!userId) {
        throw new Error('Authentication required.')
    }

    const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select(`
            user_id,
            department_id,
            name,
            role,
            is_active,
            activated_at
        `)
        .eq('user_id', userId)
        .maybeSingle()

    if (profileError) {
        throw new Error('Unable to verify your account.')
    }

    if (
        !profile ||
        !profile.is_active ||
        !profile.activated_at ||
        !['admin', 'employee'].includes(profile.role)
    ) {
        throw new Error(
            'Your account is not eligible to access Hadir. Please contact your administrator.'
        )
    }

    const { data: department, error: departmentError } = await supabase
        .from('departments')
        .select('department_id, name, code, is_active')
        .eq('department_id', profile.department_id)
        .maybeSingle()

    if (departmentError) {
        throw new Error('Unable to verify your department.')
    }

    if (!department || !department.is_active) {
        throw new Error('Your department is unavailable.')
    }

    return {
        user_id: profile.user_id,
        name: profile.name,
        role: profile.role,
        department_id: profile.department_id,
        department: department.name,
        department_code: department.code,
        is_active: profile.is_active,
        activated: true,
    }
}
