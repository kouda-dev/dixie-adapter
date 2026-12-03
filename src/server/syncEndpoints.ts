import type { CollectionSlug, GlobalSlug, PayloadHandler } from 'payload'

import type {
  DexieAdapterConfig,
  SyncBatchItem,
  SyncBatchItemResult,
  SyncPullHint,
  SyncPushRequest,
  SyncPushResponse,
} from '../types.js'

import { getEntityConfig, normalizeEntityConfig, resolveConflictStrategy } from '../config.js'
import { cacheBatchResponse, getCachedBatchResponse } from './batchCollection.js'
import { resolveConflict } from './conflictResolution.js'

/** Local API return types are narrowed per-collection; sync metadata is dynamic across all of them. */
type SyncableDoc = { sync_version?: number } & Record<string, unknown>

const processItem = async (
  req: Parameters<PayloadHandler>[0],
  pluginOptions: DexieAdapterConfig,
  item: SyncBatchItem,
): Promise<{ pull?: SyncPullHint; result: SyncBatchItemResult }> => {
  const { payload, user } = req
  const collection = item.collection as unknown as CollectionSlug
  const entity = normalizeEntityConfig(getEntityConfig(pluginOptions, 'collections', item.collection))

  try {
    if (item.op === 'create') {
      const created = (await payload.create({
        collection,
        data: { ...item.data, id: item.id, synced: true },
        overrideAccess: false,
        req,
        user,
      })) as unknown as SyncableDoc
      return {
        result: { id: item.id, status: 'synced', sync_version: created.sync_version },
      }
    }

    const current = (await payload
      .findByID({ id: item.id, collection, overrideAccess: false, req, trash: true, user })
      .catch(() => null)) as unknown as null | SyncableDoc

    if (!current) {
      return {
        pull: { collection, ids: [item.id] },
        result: { id: item.id, error: 'Document no longer exists on the server', status: 'error' },
      }
    }

    if (item.op === 'delete') {
      const hasVersionConflict = (current.sync_version ?? 0) !== item.base_sync_version
      if (hasVersionConflict) {
        // The server document is untouched and stays `synced: true` — it's the
        // authoritative state. Only the pushing client's local copy is out of sync.
        return {
          pull: { collection, ids: [item.id] },
          result: {
            id: item.id,
            conflictFields: ['*'],
            resolvedData: current,
            status: 'conflict',
            sync_version: current.sync_version,
          },
        }
      }

      // Setting `deletedAt` on a trash-enabled collection is auto-detected by Payload as a
      // trash attempt: it's checked against `access.delete` (not `access.update`) and moves
      // the document to trash — the same mechanism the admin panel's own Delete action uses.
      const deleted = (await payload.update({
        id: item.id,
        collection,
        data: { deletedAt: new Date().toISOString(), synced: true } as Record<string, unknown>,
        overrideAccess: false,
        req,
        trash: true,
        user,
      })) as unknown as SyncableDoc
      return {
        result: { id: item.id, status: 'synced', sync_version: deleted.sync_version },
      }
    }

    // op === 'update'
    const hasVersionConflict = (current.sync_version ?? 0) !== item.base_sync_version

    if (!hasVersionConflict) {
      const updated = (await payload.update({
        id: item.id,
        collection,
        data: { ...(item.data ?? {}), synced: true },
        overrideAccess: false,
        req,
        trash: true,
        user,
      })) as unknown as SyncableDoc
      return {
        result: { id: item.id, status: 'synced', sync_version: updated.sync_version },
      }
    }

    const { conflictFields, resolvedData } = resolveConflict(
      (field) => resolveConflictStrategy(pluginOptions, entity, field),
      current,
      item.data ?? {},
      item.data?.updatedAt as string | undefined,
    )

    if (!resolvedData) {
      // The server document is untouched and stays `synced: true` — only the pushing
      // client's local copy is out of sync.
      return {
        pull: { collection, ids: [item.id] },
        result: {
          id: item.id,
          conflictFields,
          resolvedData: current,
          status: 'conflict',
          sync_version: current.sync_version,
        },
      }
    }

    const updated = (await payload.update({
      id: item.id,
      collection,
      data: { ...resolvedData, synced: true },
      overrideAccess: false,
      req,
      trash: true,
      user,
    })) as unknown as SyncableDoc

    return {
      pull: conflictFields.length > 0 ? { collection, ids: [item.id] } : undefined,
      result: {
        id: item.id,
        conflictFields: conflictFields.length > 0 ? conflictFields : undefined,
        status: conflictFields.length > 0 ? 'conflict' : 'synced',
        sync_version: updated.sync_version,
      },
    }
  } catch (err) {
    // The server document (if the write didn't go through) is untouched and stays
    // `synced: true` — only the pushing client's local copy is out of sync.
    return {
      result: {
        id: item.id,
        error: err instanceof Error ? err.message : 'Unknown sync error',
        status: 'error',
      },
    }
  }
}

export const createPushHandler = (pluginOptions: DexieAdapterConfig): PayloadHandler => {
  return async (req) => {
    const body = (await req.json?.()) as SyncPushRequest | undefined
    if (!body) {
      return Response.json({ error: 'Missing request body' }, { status: 400 })
    }

    const cached = await getCachedBatchResponse(req, body.batchId)
    if (cached) {
      return Response.json(cached)
    }

    const results: SyncBatchItemResult[] = []
    const pull: SyncPullHint[] = []

    for (const item of body.items) {
      const { pull: pullHint, result } = await processItem(req, pluginOptions, item)
      results.push(result)
      if (pullHint) {
        pull.push(pullHint)
      }
    }

    const response: SyncPushResponse = { pull, results }
    await cacheBatchResponse(req, body.batchId, response)
    return Response.json(response)
  }
}

export const createPullHandler = (): PayloadHandler => {
  return async (req) => {
    const url = new URL(req.url ?? '', 'http://localhost')
    const collection = url.searchParams.get('collection')
    const since = url.searchParams.get('since')

    if (!collection) {
      return Response.json({ error: 'Missing collection query param' }, { status: 400 })
    }

    const where = since ? { updatedAt: { greater_than: since } } : undefined

    const { docs } = await req.payload.find({
      collection: collection as unknown as CollectionSlug,
      overrideAccess: false,
      req,
      sort: 'updatedAt',
      trash: true,
      user: req.user,
      where,
    })

    return Response.json({ docs })
  }
}

/**
 * Globals are single-document and read-only from the sync engine's perspective (no
 * create/delete, and no offline-push endpoint for them yet — a plain admin/API edit
 * already reaches the server directly over the network). This just lets a client pull
 * the current value into its local Dexie cache, so a document view can show it (and
 * `LocalFirstDocumentSync` can prefill from it) without waiting on an RSC round-trip.
 */
export const createGlobalPullHandler = (): PayloadHandler => {
  return async (req) => {
    const url = new URL(req.url ?? '', 'http://localhost')
    const slug = url.searchParams.get('global')

    if (!slug) {
      return Response.json({ error: 'Missing global query param' }, { status: 400 })
    }

    const doc = await req.payload.findGlobal({
      slug: slug as unknown as GlobalSlug,
      overrideAccess: false,
      req,
      user: req.user,
    })

    return Response.json({ doc })
  }
}
