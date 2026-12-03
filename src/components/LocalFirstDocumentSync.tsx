'use client'

import { useDocumentInfo } from '@payloadcms/ui'
import { useEffect, useRef } from 'react'

import type { SyncedRecord } from '../client/db.js'

import { useDexie } from './DexieClientProvider.js'

/** Dexie-only bookkeeping fields — never part of the real Payload schema, so they're stripped before `setData`. */
const DEXIE_ONLY_FIELDS = [
  'access_count',
  'base_sync_version',
  'last_accessed_at',
  'last_synced_at',
  'local_rev',
  'sync_error',
  'sync_status',
] as const

const toPayloadData = (doc: SyncedRecord): Record<string, unknown> => {
  const data = { ...doc }
  for (const field of DEXIE_ONLY_FIELDS) {
    delete data[field]
  }
  return data
}

/**
 * Mounted via `admin.components.edit.beforeDocumentControls` on every synced
 * collection/global (see plugin.ts) — reuses Payload's own Edit view entirely (every
 * field type, every admin customization, the existing Save/Delete path, which already
 * goes local-first through `adminOfflineSync`'s fetch interceptor) rather than building
 * a parallel one. All this adds is overlaying the locally-cached Dexie copy onto the
 * view's data when the server-rendered page didn't actually get real data (offline, or
 * a navigation that's still pending per `experimental.useOffline`) — then triggers a
 * background pull to refresh it. Deliberately does NOT call `setData()` when real data
 * already loaded: that triggers Payload's own "stale data, resync via getFormState()"
 * effect, a server round-trip that can come back incomplete and blank out sidebar
 * fields (e.g. the "Sync Metadata" group) — a cost worth paying only for an actual
 * cache miss, never for an already-successful load. Renders nothing.
 */
export const LocalFirstDocumentSync = () => {
  const { collectionSlug, data, globalSlug, id, setData } = useDocumentInfo()
  const { db, engine, localFindByID } = useDexie()
  const appliedRef = useRef(false)

  useEffect(() => {
    if (appliedRef.current) {
      return
    }
    appliedRef.current = true

    // True only when the server-rendered view has no real data to show yet.
    const isCacheMiss = !(data as { updatedAt?: string } | undefined)?.updatedAt

    void (async () => {
      if (collectionSlug && id) {
        const local = await localFindByID(collectionSlug, String(id))
        if (isCacheMiss && local) {
          setData(toPayloadData(local))
        }
        void engine.pull(collectionSlug, [String(id)])
      } else if (globalSlug) {
        const table = db[`global_${globalSlug}`]
        const local = table ? ((await table.get(globalSlug)) as SyncedRecord | undefined) : undefined
        if (isCacheMiss && local) {
          setData(toPayloadData(local))
        }
        void engine.pullGlobal(globalSlug)
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return null
}
