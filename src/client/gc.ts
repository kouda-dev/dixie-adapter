import type { DexieAdapterConfig } from '../types.js'
import type { DexieDatabase, SyncedRecord } from './db.js'

import { getEntityConfig, normalizeEntityConfig, resolveGcConfig } from '../config.js'

const estimateSize = (doc: SyncedRecord): number => {
  try {
    return JSON.stringify(doc).length
  } catch {
    return 0
  }
}

/**
 * Prunes the local cache per-collection, following the same defaults -> entity ->
 * field config cascade as everything else. Never touches `pending`/`conflict`/`error`
 * records — only `synced` ones are safe to discard, since the server can always
 * re-supply them on the next pull.
 */
export const runGc = async (db: DexieDatabase, pluginOptions: DexieAdapterConfig): Promise<void> => {
  for (const slug of Object.keys(pluginOptions.collections ?? {})) {
    const entityConfig = getEntityConfig(pluginOptions, 'collections', slug)
    if (!entityConfig) {
      continue
    }

    const entity = normalizeEntityConfig(entityConfig)
    const gcConfig = resolveGcConfig(pluginOptions, entity)
    const table = db[slug]
    if (!table) {
      continue
    }

    if (gcConfig.tombstoneRetentionMs) {
      const cutoff = Date.now() - gcConfig.tombstoneRetentionMs
      const stale = (await table.toArray()).filter(
        (doc) =>
          doc.sync_status === 'synced' &&
          doc.deletedAt &&
          new Date(doc.deletedAt).getTime() < cutoff,
      )
      if (stale.length > 0) {
        await table.bulkDelete(stale.map((doc) => doc.id))
      }
    }

    if (!gcConfig.maxEntries && !gcConfig.maxStorageBytes) {
      continue
    }

    const evictable = (await table.toArray()).filter((doc) => doc.sync_status === 'synced')
    const withSize = evictable.map((doc) => ({ doc, size: estimateSize(doc) }))
    let totalBytes = withSize.reduce((sum, { size }) => sum + size, 0)
    let entriesLeft = evictable.length

    const isOverLimit = () =>
      (gcConfig.maxEntries ? entriesLeft > gcConfig.maxEntries : false) ||
      (gcConfig.maxStorageBytes ? totalBytes > gcConfig.maxStorageBytes : false)

    if (!isOverLimit()) {
      continue
    }

    // Least-recently/frequently-used first.
    const sorted = withSize.sort((a, b) => {
      const freqDiff = (a.doc.access_count ?? 0) - (b.doc.access_count ?? 0)
      if (freqDiff !== 0) {
        return freqDiff
      }
      const aTime = a.doc.last_accessed_at ? new Date(a.doc.last_accessed_at).getTime() : 0
      const bTime = b.doc.last_accessed_at ? new Date(b.doc.last_accessed_at).getTime() : 0
      return aTime - bTime
    })

    const toEvict: string[] = []
    for (const { doc, size } of sorted) {
      if (!isOverLimit()) {
        break
      }
      toEvict.push(doc.id)
      entriesLeft -= 1
      totalBytes -= size
    }

    if (toEvict.length > 0) {
      await table.bulkDelete(toEvict)
    }
  }
}
