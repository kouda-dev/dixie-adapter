import type { DexieDatabase } from './db.js'

const cursorKey = (collection: string) => `cursor:${collection}`
const CURRENT_USER_KEY = 'currentUser'

export type CachedUser = { email?: string; id: string }

/** The last `updatedAt` watermark seen for a collection's pull, used as the next `since`. */
export const getPullCursor = async (db: DexieDatabase, collection: string): Promise<string | undefined> => {
  const entry = await db._meta.get(cursorKey(collection))
  return entry?.value as string | undefined
}

export const setPullCursor = async (
  db: DexieDatabase,
  collection: string,
  cursor: string,
): Promise<void> => {
  await db._meta.put({ key: cursorKey(collection), value: cursor })
}

/**
 * Caches the authenticated user so the local API can keep stamping/filtering
 * ownership fields while the device is offline and no fresh session is reachable.
 */
export const cacheCurrentUser = async (db: DexieDatabase, user: CachedUser): Promise<void> => {
  await db._meta.put({ key: CURRENT_USER_KEY, value: user })
}

export const getCachedCurrentUser = async (db: DexieDatabase): Promise<CachedUser | undefined> => {
  const entry = await db._meta.get(CURRENT_USER_KEY)
  return entry?.value as CachedUser | undefined
}

export const clearCachedCurrentUser = async (db: DexieDatabase): Promise<void> => {
  await db._meta.delete(CURRENT_USER_KEY)
}
