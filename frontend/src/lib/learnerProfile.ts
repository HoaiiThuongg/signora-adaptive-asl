import type { User } from '../api/types'

const PROFILE_KEY = 'hmi_current_user'

export function getLocalUser(): User | null {
  try {
    return JSON.parse(localStorage.getItem(PROFILE_KEY) ?? 'null') as User | null
  } catch {
    return null
  }
}

export function saveLocalUser(user: User) {
  localStorage.setItem(PROFILE_KEY, JSON.stringify(user))
}
