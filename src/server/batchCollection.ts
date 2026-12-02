import type { CollectionConfig, CollectionSlug, PayloadRequest } from 'payload'

import type { SyncPushResponse } from '../types.js'

/**
 * Internal, hidden collection used to persist push-batch results for idempotency.
 * An in-process Map would lose its cache on every restart and wouldn't be shared
 * across instances behind a load balancer; this survives both.
 */
export const DEXIE_BATCH_COLLECTION = 'dexie-sync-batches'

export const dexieBatchCollection: CollectionConfig = {
  slug: DEXIE_BATCH_COLLECTION,
  access: {
    create: () => false,
    delete: () => false,
    read: () => false,
    update: () => false,
  },
  admin: { hidden: true },
  fields: [
    { name: 'batchId', type: 'text', index: true, required: true, unique: true },
    { name: 'response', type: 'json', required: true },
  ],
  timestamps: true,
}

export const getCachedBatchResponse = async (
  req: PayloadRequest,
  batchId: string,
): Promise<SyncPushResponse | undefined> => {
  const { docs } = await req.payload.find({
    collection: DEXIE_BATCH_COLLECTION as unknown as CollectionSlug,
    limit: 1,
    overrideAccess: true,
    req,
    where: { batchId: { equals: batchId } },
  })
  return (docs[0] as unknown as { response?: SyncPushResponse } | undefined)?.response
}

export const cacheBatchResponse = async (
  req: PayloadRequest,
  batchId: string,
  response: SyncPushResponse,
): Promise<void> => {
  await req.payload
    .create({
      collection: DEXIE_BATCH_COLLECTION as unknown as CollectionSlug,
      data: { batchId, response } as Record<string, unknown>,
      overrideAccess: true,
      req,
    })
    // Two concurrent retries racing to cache the same batchId: the loser's write is
    // redundant, not an error — the first write already made the result durable.
    .catch(() => undefined)
}
