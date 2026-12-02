import type { DexieAdapterConfig } from '../types.js'

import { getEntityConfig, getOwnershipFieldName } from '../config.js'

export type DexieStoreSchema = Record<string, string>

const baseIndexes =
  'id, sync_status, deletedAt, updatedAt, local_rev, last_accessed_at, access_count'

/**
 * Builds the Dexie `.stores()` schema for every enabled collection/global, plus the
 * shared `outbox`, `_meta` (sync cursors + cached auth), and `media_cache` (offline
 * blob cache) tables used by the sync engine. `indexedFieldsBySlug` — field names with
 * `index: true` on the real Payload collection, not the fields themselves (those can
 * carry functions, e.g. `label`, that aren't serializable across the server/client
 * boundary `DexieProvider` sits on) — lets local indexes mirror the real schema.
 */
export const buildDexieSchema = (
  pluginOptions: DexieAdapterConfig,
  indexedFieldsBySlug: Record<string, string[]> = {},
): DexieStoreSchema => {
  const schema: DexieStoreSchema = {
    _meta: 'key',
    media_cache: 'id, collection, recordId, field',
    outbox: '++seq, collection, id, op, createdAt',
  }

  for (const slug of Object.keys(pluginOptions.collections ?? {})) {
    const entityConfig = getEntityConfig(pluginOptions, 'collections', slug)
    if (!entityConfig) {
      continue
    }
    const ownerField = getOwnershipFieldName(entityConfig)
    const indexedFields = indexedFieldsBySlug[slug] ?? []

    const indexes = [baseIndexes, ownerField, ...indexedFields].filter(Boolean)
    schema[slug] = [...new Set(indexes.join(', ').split(', '))].join(', ')
  }

  for (const slug of Object.keys(pluginOptions.globals ?? {})) {
    // Globals are single-document; keyed by their slug as the id.
    const indexedFields = indexedFieldsBySlug[slug] ?? []
    const indexes = [baseIndexes, ...indexedFields].filter(Boolean)
    schema[`global_${slug}`] = [...new Set(indexes.join(', ').split(', '))].join(', ')
  }

  return schema
}
