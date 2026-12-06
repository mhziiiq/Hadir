
import { supabase } from './supabase'

async function callRPC(name, params = {}) {
    const { data, error } = await supabase.rpc(name, params)

    if (error) {
        if (error.code === '42501') {
            throw new Error(
                'You are not authorised to perform this action.'
            )
        }

        if (error.code === '22023') {
            throw new Error('Please check the information entered.')
        }

        throw new Error('Unable to complete the request. Please try again.')
    }

    return data
}

async function callAdminFunction(name, body) {
    const { data, error } = await supabase.auth.getSession()

    if (error || !data.session) {
        throw new Error('Please sign in again.')
    }

    let response

    try {
        response = await fetch(
            `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/${name}`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
                    Authorization: `Bearer ${data.session.access_token}`,
                },
                body: JSON.stringify(body),
            }
        )
    } catch {
        throw new Error(
            'Connection interrupted. Retry the same request.'
        )
    }

    const result = await response.json().catch(() => null)

    if (!response.ok) {
        switch (response.status) {
            case 401:
                throw new Error('Please sign in again.')

            case 403:
                throw new Error(
                    'You are not authorised to perform this action.'
                )

            case 409:
                throw new Error(
                    'Registration request conflict. Contact your administrator.'
                )

            case 422:
                throw new Error('Please check the information entered.')

            case 429:
                throw new Error('Too many requests. Please try again later.')

            case 502:
                throw new Error(
                    'Registration could not be confirmed. Retry the same request.'
                )

            case 503:
                throw new Error(
                    'The service is temporarily unavailable. Please try again.'
                )

            default:
                throw new Error('Unable to complete the request.')
        }
    }

    if (!result) {
        throw new Error('Unable to confirm the server response.')
    }

    return result
}

export async function getDepartmentMembers() {
    const data = await callRPC('department_directory')
    return data ?? []
}

export async function registerEmployee(name, requestId) {
    const cleanName = name.trim()

    if (
        !cleanName ||
        cleanName.length > 120 ||
        /[\u0000-\u001F\u007F-\u009F]/.test(cleanName)
    ) {
        throw new Error('Enter a valid employee name.')
    }

    if (!requestId) {
        throw new Error('Registration request ID is required.')
    }

    return callAdminFunction('register-employee', {
        name: cleanName,
        request_id: requestId,
    })
}

export async function updateEmployeeName(userId, name) {
    const cleanName = name.trim()

    if (
        !cleanName ||
        cleanName.length > 120 ||
        /[\u0000-\u001F\u007F-\u009F]/.test(cleanName)
    ) {
        throw new Error('Enter a valid employee name.')
    }

    const data = await callRPC('update_employee_name', {
        p_target_user_id: userId,
        p_name: cleanName,
    })

    return data?.[0]
}

export async function deactivateEmployee(userId) {
    const data = await callRPC('deactivate_employee', {
        p_target_user_id: userId,
    })

    return data?.[0]
}

export async function reactivateEmployee(userId) {
    const data = await callRPC('reactivate_employee', {
        p_target_user_id: userId,
    })

    return data?.[0]
}

export async function generateActivationCode(userId) {
    return callAdminFunction('generate-activation-code', {
        user_id: userId,
    })
}
