import type { DexieDatabase } from './db.js'
import type { CachedUser } from './meta.js'

import { cacheCurrentUser, getCachedCurrentUser } from './meta.js'

/**
 * Resolves the current user for ownership stamping/filtering: tries the network
 * first (keeping the cache fresh), and falls back to the last-known cached user
 * when offline or the request fails. Returns undefined only if neither works —
 * i.e. the device has never been online while authenticated.
 */
export const resolveCurrentUser = async (
  db: DexieDatabase,
  options: { fetchImpl?: typeof fetch; meEndpoint?: string } = {},
): Promise<CachedUser | undefined> => {
  const fetchImpl = options.fetchImpl ?? fetch.bind(globalThis)
  const meEndpoint = options.meEndpoint ?? '/api/users/me'

  try {
    const res = await fetchImpl(meEndpoint, { credentials: 'include' })
    if (res.ok) {
      const body = (await res.json()) as { user?: { email?: string; id: string } }
      if (body.user) {
        const cached: CachedUser = { id: body.user.id, email: body.user.email }
        await cacheCurrentUser(db, cached)
        return cached
      }
    }
  } catch {
    // Offline or unreachable — fall back to whatever was cached from the last session.
  }

  return getCachedCurrentUser(db)
}
