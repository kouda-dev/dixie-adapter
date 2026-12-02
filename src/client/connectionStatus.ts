type Listener = (online: boolean) => void

const listeners = new Set<Listener>()

/** `null` = unknown (no real request has succeeded or failed yet); treated as optimistic/online. */
let status: boolean | null = null
let fetchPatched = false

const notify = () => {
  for (const listener of listeners) {
    listener(status ?? true)
  }
}

/** Call after any real request completes with a response (even a non-2xx one — the server was reached). */
export const reportNetworkSuccess = (): void => {
  if (status !== true) {
    status = true
    notify()
  }
}

/** Call when a real request fails at the network level (fetch throws — DNS/offline/timeout, not an HTTP error). */
export const reportNetworkFailure = (): void => {
  if (status !== false) {
    status = false
    notify()
  }
}

export const getConnectionStatus = (): boolean => status ?? true

export const subscribeConnectionStatus = (listener: Listener): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/**
 * Monkey-patches the global `fetch` exactly once so every real request anywhere in the
 * app — ours or not — updates connection status reactively, with no synthetic polling.
 * Idempotent: safe to call from multiple components/modules.
 */
export const installFetchConnectionMonitor = (): void => {
  if (fetchPatched || typeof window === 'undefined' || typeof window.fetch !== 'function') {
    return
  }
  fetchPatched = true

  const originalFetch = window.fetch.bind(window)
  window.fetch = async (...args: Parameters<typeof fetch>) => {
    try {
      const response = await originalFetch(...args)
      reportNetworkSuccess()
      return response
    } catch (err) {
      reportNetworkFailure()
      throw err
    }
  }
}
