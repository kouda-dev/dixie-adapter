import type { DexieAdapterConfig, MediaFieldConfig } from '../types.js'
import type { DexieDatabase, SyncedRecord } from './db.js'

import { getEntityConfig, normalizeEntityConfig, resolveMediaConfig } from '../config.js'

/** Marker field name for whole-record caching, when the collection itself is upload-enabled. */
const SELF_FIELD = '__self__'

const cacheKey = (collection: string, recordId: string, field: string) =>
  `${collection}:${recordId}:${field}`

const cacheBlob = async (
  db: DexieDatabase,
  fetchImpl: typeof fetch,
  mediaConfig: MediaFieldConfig,
  collection: string,
  field: string,
  recordId: string,
  url: string,
): Promise<void> => {
  try {
    const res = await fetchImpl(url)
    if (!res.ok) {
      return
    }
    const blob = await res.blob()
    if (mediaConfig.maxBytes && blob.size > mediaConfig.maxBytes) {
      return
    }

    await db.media_cache.put({
      id: cacheKey(collection, recordId, field),
      blob,
      cachedAt: new Date().toISOString(),
      collection,
      field,
      recordId,
      size: blob.size,
    })
  } catch {
    // Best-effort: leave it uncached, the UI falls back to the remote URL when online.
  }
}

/**
 * Best-effort offline cache for media. Two cases, both opt-in via `media.enabled`:
 *  - A field referencing an upload collection (e.g. a `coverImage` relationship) —
 *    requires the field to be populated (depth > 0) so a `.url` is available.
 *  - The collection itself is upload-enabled (`collection.upload`) — the record's own
 *    `url` is cached directly, configured via the entity-level `media` option.
 */
export const cacheRecordMedia = async (
  db: DexieDatabase,
  pluginOptions: DexieAdapterConfig,
  collection: string,
  record: SyncedRecord,
  fetchImpl: typeof fetch = fetch.bind(globalThis),
): Promise<void> => {
  const entity = normalizeEntityConfig(getEntityConfig(pluginOptions, 'collections', collection))
  const recordId = String(record.id)

  const selfMediaConfig = resolveMediaConfig(pluginOptions, entity)
  if (selfMediaConfig.enabled && typeof record.url === 'string') {
    await cacheBlob(db, fetchImpl, selfMediaConfig, collection, SELF_FIELD, recordId, record.url)
  }

  for (const field of Object.keys(entity.fields ?? {})) {
    const mediaConfig = resolveMediaConfig(pluginOptions, entity, field)
    if (!mediaConfig.enabled) {
      continue
    }

    const value = record[field] as { url?: string } | string | undefined
    const url = typeof value === 'object' ? value?.url : undefined
    if (!url) {
      continue
    }

    await cacheBlob(db, fetchImpl, mediaConfig, collection, field, recordId, url)
  }
}

export const getCachedMediaBlob = async (
  db: DexieDatabase,
  collection: string,
  recordId: string,
  field: string,
): Promise<Blob | undefined> => (await db.media_cache.get(cacheKey(collection, recordId, field)))?.blob

/** Convenience for the whole-collection-upload case (collection.upload + entity-level `media`). */
export const getCachedSelfMediaBlob = async (
  db: DexieDatabase,
  collection: string,
  recordId: string,
): Promise<Blob | undefined> => getCachedMediaBlob(db, collection, recordId, SELF_FIELD)
