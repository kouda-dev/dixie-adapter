import type { DexieAdapterConfig } from '../types.js'
import type { SyncedRecord } from './db.js'
import type { WhereClause } from './where.js'

import { getEntityConfig } from '../config.js'
import { reportNetworkFailure, reportNetworkSuccess } from './connectionStatus.js'
import { parseWhereFromSearchParams } from './where.js'

export type AdminOfflineApi = {
  localCreate: (collection: string, data: Record<string, unknown>) => Promise<SyncedRecord>
  localDelete: (collection: string, id: string) => Promise<void>
  /** `where`, when given, is resolved by Dexie — an indexed `bulkGet` for a plain id
   * list, Dexie's own `Collection#filter()` predicate otherwise. See client/where.ts. */
  localFind: (collection: string, where?: WhereClause) => Promise<SyncedRecord[]>
  localFindByID: (collection: string, id: string) => Promise<SyncedRecord | undefined>
  localUpdate: (collection: string, id: string, data: Record<string, unknown>) => Promise<SyncedRecord>
}

let patched = false

const jsonResponse = (body: unknown, status: number): Response =>
  new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' }, status })

const readRequestBody = async (input: RequestInfo | URL, init: RequestInit | undefined): Promise<unknown> => {
  if (init?.body && typeof init.body === 'string') {
    try {
      return JSON.parse(init.body)
    } catch {
      return undefined
    }
  }
  if (input instanceof Request) {
    try {
      return await input.clone().json()
    } catch {
      return undefined
    }
  }
  return undefined
}

const getRequestUrl = (input: RequestInfo | URL): string => {
  if (typeof input === 'string') {
    return input
  }
  if (input instanceof Request) {
    return input.url
  }
  return input.toString()
}

const getRequestMethod = (input: RequestInfo | URL, init: RequestInit | undefined): string => {
  if (init?.method) {
    return init.method.toUpperCase()
  }
  if (input instanceof Request) {
    return input.method.toUpperCase()
  }
  return 'GET'
}

/** Applies `op` to every locally-cached doc matching `where`, building Payload's bulk-op response shape. */
const runBulkOp = async (
  api: AdminOfflineApi,
  collection: string,
  where: undefined | WhereClause,
  op: (doc: SyncedRecord) => Promise<SyncedRecord | undefined>,
  verb: 'Deleted' | 'Updated',
): Promise<Response> => {
  const matched = await api.localFind(collection, where)

  const docs: SyncedRecord[] = []
  const errors: Array<{ id: unknown; message: string }> = []

  for (const doc of matched) {
    try {
      const result = await op(doc)
      docs.push(result ?? doc)
    } catch (err) {
      errors.push({ id: doc.id, message: err instanceof Error ? err.message : 'Unknown error' })
    }
  }

  return jsonResponse(
    {
      docs,
      errors,
      message: `${verb} ${docs.length} ${collection} successfully. (queued offline)`,
    },
    errors.length > 0 ? 400 : 200,
  )
}

/**
 * Mimics Payload's REST response shape ({ doc, message } for single-record
 * mutations; { docs, errors, message } for bulk ones) closely enough that the admin
 * SPA's own success handling (toasts, navigation, list refresh) runs the same way it
 * would for a real server response. Best-effort: this is coupled to Payload's current
 * REST contract, not a guarantee across versions. Bulk ops are resolved against
 * whatever `where` clause the admin sent — see client/where.ts for which operators
 * are understood; an unsupported one excludes matching docs rather than including them.
 */
const tryOfflineFallback = async (
  pluginOptions: DexieAdapterConfig,
  api: AdminOfflineApi,
  input: RequestInfo | URL,
  init: RequestInit | undefined,
): Promise<Response | undefined> => {
  const url = getRequestUrl(input)
  let parsedUrl: URL
  try {
    parsedUrl = new URL(url, typeof window === 'undefined' ? 'http://localhost' : window.location.origin)
  } catch {
    return undefined
  }
  const pathname = parsedUrl.pathname

  const match = /^\/api\/([^/?]+)(?:\/([^/?]+))?\/?$/.exec(pathname)
  if (!match) {
    return undefined
  }
  const [, collection, id] = match
  if (!getEntityConfig(pluginOptions, 'collections', collection)) {
    return undefined
  }

  const method = getRequestMethod(input, init)

  try {
    if (method === 'DELETE' && id) {
      await api.localDelete(collection, id)
      return jsonResponse({ doc: { id }, message: 'Deleted successfully. (queued offline)' }, 200)
    }

    if (method === 'DELETE' && !id) {
      const where = parseWhereFromSearchParams(parsedUrl.searchParams)
      return runBulkOp(
        api,
        collection,
        where,
        async (doc) => {
          await api.localDelete(collection, doc.id)
          return doc
        },
        'Deleted',
      )
    }

    if ((method === 'PATCH' || method === 'PUT') && id) {
      const data = (await readRequestBody(input, init)) as Record<string, unknown> | undefined
      const updated = await api.localUpdate(collection, id, data ?? {})
      return jsonResponse({ doc: updated, message: 'Updated successfully. (queued offline)' }, 200)
    }

    if ((method === 'PATCH' || method === 'PUT') && !id) {
      const where = parseWhereFromSearchParams(parsedUrl.searchParams)
      const data = (await readRequestBody(input, init)) as Record<string, unknown> | undefined
      return runBulkOp(
        api,
        collection,
        where,
        (doc) => api.localUpdate(collection, doc.id, data ?? {}),
        'Updated',
      )
    }

    if (method === 'POST' && !id) {
      const data = (await readRequestBody(input, init)) as Record<string, unknown> | undefined
      const created = await api.localCreate(collection, data ?? {})
      return jsonResponse({ doc: created, message: 'Created successfully. (queued offline)' }, 201)
    }

    if (method === 'GET' && id) {
      const doc = await api.localFindByID(collection, id)
      return doc ? jsonResponse(doc, 200) : undefined
    }

    if (method === 'GET' && !id) {
      const where = parseWhereFromSearchParams(parsedUrl.searchParams)
      const docs = await api.localFind(collection, where)
      return jsonResponse(
        {
          docs,
          hasNextPage: false,
          hasPrevPage: false,
          limit: docs.length,
          page: 1,
          totalDocs: docs.length,
          totalPages: 1,
        },
        200,
      )
    }
  } catch {
    return undefined
  }

  return undefined
}

/**
 * Installs a global fetch interceptor (once, idempotent) so the admin panel's own
 * REST calls for synced collections fall back to the local Dexie cache — queued for
 * the sync endpoint — when the real request fails at the network level, instead of
 * erroring and stalling the admin UI. Opt-in via `DexieAdapterConfig.adminOffline`.
 */
export const installAdminOfflineInterceptor = (pluginOptions: DexieAdapterConfig, api: AdminOfflineApi): void => {
  if (patched || typeof window === 'undefined' || typeof window.fetch !== 'function') {
    return
  }
  patched = true

  const originalFetch = window.fetch.bind(window)
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    try {
      const response = await originalFetch(input, init)
      reportNetworkSuccess()
      return response
    } catch (err) {
      reportNetworkFailure()
      const fallback = await tryOfflineFallback(pluginOptions, api, input, init)
      if (fallback) {
        return fallback
      }
      throw err
    }
  }
}
