'use client'

import { useLiveQuery } from 'dexie-react-hooks'
import { createContext, type ReactNode, use, useEffect, useMemo, useRef, useState } from 'react'

import type { DexieDatabase, SyncedRecord } from '../client/db.js'
import type { CachedUser } from '../client/meta.js'
import type { SyncEngine } from '../client/syncEngine.js'
import type { WhereClause } from '../client/where.js'
import type { DexieAdapterConfig, OwnershipConfig } from '../types.js'

import { localCreate, localDelete, localFind, localFindByID, localUpdate } from '../client/api.js'
import { resolveCurrentUser } from '../client/auth.js'
import { createDexieDatabase } from '../client/db.js'
import { createSyncEngine } from '../client/syncEngine.js'
import { getEntityConfig, normalizeEntityConfig } from '../config.js'

const getOwnershipConfig = (
  pluginOptions: DexieAdapterConfig,
  collection: string,
): OwnershipConfig | undefined => {
  const entity = normalizeEntityConfig(getEntityConfig(pluginOptions, 'collections', collection))
  if (!entity.ownership) {
    return undefined
  }
  return entity.ownership === true ? {} : entity.ownership
}

export type DexieContextValue = {
  /** The underlying Dexie instance — use with `useDexieLiveQuery` or Dexie's own `liveQuery`. */
  db: DexieDatabase
  engine: SyncEngine
  localCreate: (collection: string, data: Record<string, unknown>) => Promise<SyncedRecord>
  localDelete: (collection: string, id: string) => Promise<void>
  localFind: (collection: string, where?: WhereClause) => Promise<SyncedRecord[]>
  localFindByID: (collection: string, id: string) => Promise<SyncedRecord | undefined>
  localUpdate: (collection: string, id: string, data: Record<string, unknown>) => Promise<SyncedRecord>
  /** The same config passed to the `dexieAdapter` plugin — e.g. to check which collections are enabled. */
  pluginOptions: DexieAdapterConfig
  /** True once the initial current-user resolution (network-or-cache) has completed. */
  ready: boolean
  user?: CachedUser
}

const DexieContext = createContext<DexieContextValue | undefined>(undefined)

export type DexieClientProviderProps = {
  children: ReactNode
  /** Override fetch (e.g. for testing); defaults to the global fetch. */
  fetchImpl?: typeof fetch
  /**
   * Collection/global slug -> names of fields with `index: true` on the real Payload
   * collection, so the local Dexie schema's indexes mirror the real one.
   */
  indexedFieldsBySlug?: Record<string, string[]>
  /** Endpoint used to resolve the current user. Defaults to '/api/users/me'. */
  meEndpoint?: string
  /** The same config object passed to the `dexieAdapter` plugin on the server. */
  pluginOptions: DexieAdapterConfig
}

/**
 * Sets up the Dexie database and sync engine once, resolves the current user, and
 * exposes everything (local API pre-bound with ownership/userId, the sync engine, and
 * the raw Dexie instance for live queries) through context — so consumers don't have
 * to wire any of this up themselves.
 */
export const DexieClientProvider = ({
  children,
  fetchImpl,
  indexedFieldsBySlug,
  meEndpoint,
  pluginOptions,
}: DexieClientProviderProps) => {
  const dbRef = useRef<DexieDatabase | undefined>(undefined)
  const engineRef = useRef<SyncEngine | undefined>(undefined)
  const [user, setUser] = useState<CachedUser | undefined>(undefined)
  const [ready, setReady] = useState(false)

  dbRef.current ??= createDexieDatabase(pluginOptions, indexedFieldsBySlug ?? {})
  engineRef.current ??= createSyncEngine({ db: dbRef.current, fetchImpl, pluginOptions })

  useEffect(() => {
    const engine = engineRef.current as SyncEngine
    engine.startPolling()
    engine.startWebsocket()
    engine.startGc()

    void resolveCurrentUser(dbRef.current as DexieDatabase, { fetchImpl, meEndpoint }).then((cachedUser) => {
      setUser(cachedUser)
      setReady(true)
    })

    return () => engine.stop()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const value = useMemo<DexieContextValue>(() => {
    const db = dbRef.current as DexieDatabase
    const engine = engineRef.current as SyncEngine
    const ctx = { db, userId: user?.id }

    return {
      db,
      engine,
      localCreate: (collection, data) =>
        localCreate(ctx, collection, data, { ownership: getOwnershipConfig(pluginOptions, collection) }),
      localDelete: (collection, id) => localDelete(ctx, collection, id),
      localFind: (collection, where) =>
        localFind(ctx, collection, { ownership: getOwnershipConfig(pluginOptions, collection), where }),
      localFindByID: (collection, id) => localFindByID(ctx, collection, id),
      localUpdate: (collection, id, data) => localUpdate(ctx, collection, id, data),
      pluginOptions,
      ready,
      user,
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, ready])

  return <DexieContext value={value}>{children}</DexieContext>
}

export const useDexie = (): DexieContextValue => {
  const ctx = use(DexieContext)
  if (!ctx) {
    throw new Error('useDexie() must be called within a <DexieProvider>')
  }
  return ctx
}

/** Thin wrapper over dexie-react-hooks's `useLiveQuery`, scoped to this provider's `db`. */
export function useDexieLiveQuery<T>(
  querier: (db: DexieDatabase) => Promise<T> | T,
  deps: unknown[] = [],
): T | undefined {
  const { db } = useDexie()
   
  return useLiveQuery(() => querier(db), deps)
}
