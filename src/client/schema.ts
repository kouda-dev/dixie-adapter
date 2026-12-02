import type { Field } from 'payload'

import type { DexieAdapterConfig } from '../types.js'

import { getEntityConfig, getOwnershipFieldName } from '../config.js'
import { getIndexedFieldNames } from '../fields.js'

export type DexieStoreSchema = Record<string, string>

const baseIndexes =
  'id, sync_status, deletedAt, updatedAt, local_rev, last_accessed_at, access_count'

/**
 * Builds the Dexie `.stores()` schema for every enabled collection/global, plus the
 * shared `outbox`, `_meta` (sync cursors + cached auth), and `media_cache` (offline
 * blob cache) tables used by the sync engine. `fieldsBySlug` — the actual Payload
 * field arrays for each collection — lets indexes mirror whatever `index: true` the
 * real collection declares, rather than duplicating a hand-maintained list.
 */
export const buildDexieSchema = (
  pluginOptions: DexieAdapterConfig,
  fieldsBySlug: Record<string, Field[]> = {},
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
    const collectionFields = fieldsBySlug[slug]
    const indexedFields = collectionFields ? getIndexedFieldNames(collectionFields) : []

    const indexes = [baseIndexes, ownerField, ...indexedFields].filter(Boolean)
    schema[slug] = [...new Set(indexes.join(', ').split(', '))].join(', ')
  }

  for (const slug of Object.keys(pluginOptions.globals ?? {})) {
    // Globals are single-document; keyed by their slug as the id.
    const collectionFields = fieldsBySlug[slug]
    const indexedFields = collectionFields ? getIndexedFieldNames(collectionFields) : []
    const indexes = [baseIndexes, ...indexedFields].filter(Boolean)
    schema[`global_${slug}`] = [...new Set(indexes.join(', ').split(', '))].join(', ')
  }

  return schema
}
