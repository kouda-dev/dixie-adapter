import type { OwnershipConfig } from '../types.js'
import type { DexieDatabase, SyncedRecord } from './db.js'

import { createRecordId } from '../id.js'
import { extractIdsFromWhere, matchesWhere, type WhereClause } from './where.js'

export type LocalApiContext = {
  db: DexieDatabase
  /** Current user id, used to stamp ownership fields and filter owned queries. */
  userId?: string
}

type ResolvedOwnership = {
  localFilter: (doc: Record<string, unknown>, userId: string) => boolean
  stamp: (userId: string) => Record<string, unknown>
}

/** Mirrors accessControl.ts's server-side defaulting: same `field` fallback, injectable override. */
const resolveOwnership = (ownership: OwnershipConfig): ResolvedOwnership => {
  const field = ownership.field ?? 'owner'
  return {
    localFilter: ownership.localFilter ?? ((doc, userId) => doc[field] === userId),
    stamp: ownership.stamp ?? ((userId) => ({ [field]: userId })),
  }
}

const now = () => new Date().toISOString()

const table = (ctx: LocalApiContext, collection: string) =>
  (ctx.db as unknown as Record<string, DexieDatabase[keyof DexieDatabase]>)[collection]

/** Bumps the frequency/recency bookkeeping used by GC's least-recently/frequently-used eviction. */
const touch = async (coll: DexieDatabase[keyof DexieDatabase], doc: SyncedRecord): Promise<void> => {
  await coll.put({
    ...doc,
    access_count: (doc.access_count ?? 0) + 1,
    last_accessed_at: now(),
  })
}

export const localFind = async (
  ctx: LocalApiContext,
  collection: string,
  options: { ownership?: OwnershipConfig; where?: WhereClause } = {},
): Promise<SyncedRecord[]> => {
  const coll = table(ctx, collection)

  // The common case — "these specific ids" — gets Dexie's actual indexed primary-key
  // lookup (bulkGet) instead of a full-table scan; anything else still goes through
  // Dexie's own predicate-filtering Collection API rather than an in-memory Array#filter.
  const ids = extractIdsFromWhere(options.where)
  let docs: SyncedRecord[]
  if (ids) {
    docs = (await coll.bulkGet(ids)).filter((doc): doc is SyncedRecord => Boolean(doc))
  } else {
    docs = await coll
      .toCollection()
      .filter((doc) => matchesWhere(doc, options.where))
      .toArray()
  }

  docs = docs.filter((doc) => !doc.deletedAt)

  if (options.ownership && ctx.userId) {
    const { localFilter } = resolveOwnership(options.ownership)
    docs = docs.filter((doc) => localFilter(doc, ctx.userId as string))
  }

  await Promise.all(docs.map((doc) => touch(coll, doc)))

  return docs
}

export const localFindByID = async (
  ctx: LocalApiContext,
  collection: string,
  id: string,
): Promise<SyncedRecord | undefined> => {
  const coll = table(ctx, collection)
  const doc = await coll.get(id)
  if (!doc || doc.deletedAt) {
    return undefined
  }
  await touch(coll, doc)
  return doc
}

export const localCreate = async (
  ctx: LocalApiContext,
  collection: string,
  data: Record<string, unknown>,
  options: { ownership?: OwnershipConfig } = {},
): Promise<SyncedRecord> => {
  const coll = table(ctx, collection)
  const id = createRecordId()
  const timestamp = now()

  const stampData = options.ownership && ctx.userId ? resolveOwnership(options.ownership).stamp(ctx.userId) : {}

  const record: SyncedRecord = {
    ...data,
    ...stampData,
    id,
    createdAt: timestamp,
    local_rev: 1,
    sync_status: 'pending',
    synced: false,
    updatedAt: timestamp,
  }

  await coll.put(record)
  await ctx.db.outbox.add({
    id,
    collection,
    createdAt: timestamp,
    data: record,
    op: 'create',
  })

  return record
}

export const localUpdate = async (
  ctx: LocalApiContext,
  collection: string,
  id: string,
  data: Record<string, unknown>,
): Promise<SyncedRecord> => {
  const coll = table(ctx, collection)
  const existing = await coll.get(id)
  if (!existing) {
    throw new Error(`Cannot update ${collection}/${id}: not found locally`)
  }

  const record: SyncedRecord = {
    ...existing,
    ...data,
    local_rev: (existing.local_rev ?? 0) + 1,
    sync_status: 'pending',
    synced: false,
    updatedAt: now(),
  }

  await coll.put(record)
  await ctx.db.outbox.add({
    id,
    collection,
    createdAt: now(),
    data,
    op: 'update',
  })

  return record
}

export const localDelete = async (
  ctx: LocalApiContext,
  collection: string,
  id: string,
): Promise<void> => {
  const coll = table(ctx, collection)
  const existing = await coll.get(id)
  if (!existing) {
    return
  }

  await coll.put({ ...existing, deletedAt: now(), sync_status: 'pending', synced: false })
  await ctx.db.outbox.add({
    id,
    collection,
    createdAt: now(),
    op: 'delete',
  })
}
