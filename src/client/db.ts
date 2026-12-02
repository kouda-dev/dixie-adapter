import { Dexie, type EntityTable } from 'dexie'

import type { DexieAdapterConfig, SyncMetaFields } from '../types.js'

import { buildDexieSchema } from './schema.js'

export type OutboxEntry = {
  collection: string
  createdAt: string
  data?: Record<string, unknown>
  id: string
  op: 'create' | 'delete' | 'update'
  seq?: number
}

export type SyncedRecord = { id: string } & Record<string, unknown> & SyncMetaFields

/** Small key/value table for sync cursors and the cached-offline-auth user. */
export type MetaEntry = { key: string; value: unknown }

/** Cached binary payload for one media field on one document, keyed by a composite id. */
export type MediaCacheEntry = {
  blob: Blob
  cachedAt: string
  collection: string
  field: string
  id: string
  recordId: string
  size: number
}

export type DexieDatabase = {
  _meta: EntityTable<MetaEntry, 'key'>
  media_cache: EntityTable<MediaCacheEntry, 'id'>
  outbox: EntityTable<OutboxEntry, 'seq'>
} & Dexie &
  Record<string, EntityTable<SyncedRecord, 'id'>>

/**
 * Creates the app's Dexie database from the same plugin options passed to the Payload
 * config, so the local schema always mirrors the server's enabled entities. Pass
 * `indexedFieldsBySlug` (collection/global slug -> names of fields with `index: true`
 * on the real Payload collection) so locally indexed fields mirror the real schema.
 * `dbName` defaults to `pluginOptions.dbName` (falling back to 'dexie'); bump
 * `pluginOptions.version` when your config's shape changes.
 */
export const createDexieDatabase = (
  pluginOptions: DexieAdapterConfig,
  indexedFieldsBySlug: Record<string, string[]> = {},
  dbName?: string,
): DexieDatabase => {
  const db = new Dexie(dbName ?? pluginOptions.dbName ?? 'dexie') as DexieDatabase
  const schema = buildDexieSchema(pluginOptions, indexedFieldsBySlug)
  db.version(pluginOptions.version ?? 1).stores(schema)
  return db
}
