const KEY = 'gym-tracker:history-collapsed'

/** Whether History cards start collapsed: a choice of this device, not of the account. */
export function readHistoryCollapsed(): boolean {
  try {
    return localStorage.getItem(KEY) === 'true'
  } catch {
    return false
  }
}

export function writeHistoryCollapsed(collapsed: boolean) {
  try {
    localStorage.setItem(KEY, String(collapsed))
  } catch {
    // Storage blocked: the choice lasts until the page is left.
  }
}
