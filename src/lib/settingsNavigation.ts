import type { AppView } from '../types/navigation'

export const SETTINGS_SECTION_STORAGE_KEY = 'shadowchat:settings-section'
export const SETTINGS_MAIN_EVENT = 'shadowchat:settings-main'

export function clearSettingsRequest() {
  try {
    window.sessionStorage.removeItem(SETTINGS_SECTION_STORAGE_KEY)
  } catch {
    // Private browsing may disable storage. URL navigation still works.
  }
}

export function openSettingsMain(onViewChange: (view: AppView) => void) {
  if (typeof window !== 'undefined') {
    clearSettingsRequest()
    const url = new URL(window.location.href)
    if (url.searchParams.has('settingsSection')) {
      url.searchParams.delete('settingsSection')
      window.history.replaceState(window.history.state, '', url)
    }
    window.dispatchEvent(new CustomEvent(SETTINGS_MAIN_EVENT))
  }
  onViewChange('settings')
}
