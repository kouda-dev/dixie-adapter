import { createId } from '@paralleldrive/cuid2'

import type { DexieAdapterConfig, SyncBatchItem, SyncPushRequest, SyncPushResponse } from '../types.js'
import type { DexieDatabase, OutboxEntry, SyncedRecord } from './db.js'

import { reportNetworkFailure, reportNetworkSuccess, subscribeConnectionStatus } from './connectionStatus.js'
import { runGc } from './gc.js'
import { cacheRecordMedia } from './media.js'
import { getPullCursor, setPullCursor } from './meta.js'
import { beginSyncActivity, endSyncActivity } from './syncActivity.js'
import { TabCoordinator } from './tabCoordinator.js'

export type SyncEngineOptions = {
  db: DexieDatabase
  fetchImpl?: typeof fetch
  globalPullEndpoint?: string
  pluginOptions: DexieAdapterConfig
  pullEndpoint?: string
  pushEndpoint?: string
}

const DEFAULT_PUSH_ENDPOINT = '/api/dexie-sync/push'
const DEFAULT_PULL_ENDPOINT = '/api/dexie-sync/pull'
const DEFAULT_GLOBAL_PULL_ENDPOINT = '/api/dexie-sync/pull-global'

export class SyncEngine {
  private coordinator: TabCoordinator
  private fetchImpl: typeof fetch
  private gcHandle?: ReturnType<typeof setInterval>
  /** Bound so stop() can remove the exact listener reference added by attachReconnectListeners(). */
  private readonly handleOnline = (): void => {
    void this.syncTick()
  }
  private options: SyncEngineOptions
  private pollHandle?: ReturnType<typeof setInterval>
  /** True once stop() has torn the coordinator down; the next access recreates it. */
  private stopped = false
  private unsubscribeConnectionStatus?: () => void

  private unsubscribeWebsocket?: () => void

  constructor(options: SyncEngineOptions) {
    this.options = options
    this.fetchImpl = options.fetchImpl ?? fetch.bind(globalThis)
    this.coordinator = new TabCoordinator()
    this.attachReconnectListeners()
  }

  private async applyResponse(pending: OutboxEntry[], response: SyncPushResponse): Promise<void> {
    const timestamp = new Date().toISOString()

    for (const result of response.results) {
      const entry = pending.find((p) => p.id === result.id)
      if (!entry) {
        continue
      }
      const table = this.options.db[entry.collection]
      if (!table) {
        continue
      }

      if (result.status === 'synced') {
        const doc = await table.get(result.id)
        if (doc) {
          await table.put({
            ...doc,
            base_sync_version: result.sync_version,
            last_synced_at: timestamp,
            sync_error: null,
            sync_status: 'synced',
            sync_version: result.sync_version,
            synced: true,
          })
        }
      } else if (result.status === 'conflict') {
        const doc = await table.get(result.id)
        if (doc) {
          await table.put({
            ...doc,
            ...(result.resolvedData ?? {}),
            sync_status: 'conflict',
            synced: false,
          })
        }
      } else {
        const doc = await table.get(result.id)
        if (doc) {
          await table.put({ ...doc, sync_error: result.error, sync_status: 'error', synced: false })
        }
      }

      if (entry.seq !== undefined) {
        await this.options.db.outbox.delete(entry.seq)
      }
    }
  }

  /**
   * Push-on-reconnect: without this, a pending outbox (e.g. an offline delete) only
   * ever gets flushed on the next poll tick, which can be minutes away — or never, for
   * the pull-only 'websocket'/'none' transports, since neither one pushes on its own.
   * Two independent signals, since either can fire without the other: the browser's own
   * online/offline events (e.g. DevTools' network-offline toggle), and our own
   * fetch-outcome-based connection status (e.g. the server process being down while the
   * network interface itself never actually goes offline). Called from the constructor
   * and again from ensureCoordinator() after a restart, since stop() tears both down.
   */
  private attachReconnectListeners(): void {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.handleOnline)
    }
    this.unsubscribeConnectionStatus = subscribeConnectionStatus((online) => {
      if (online) {
        void this.syncTick()
      }
    })
  }

  /**
   * Recreates the tab coordinator (and the reconnect listeners stop() tore down) if
   * a previous stop() ran. Needed because React effects (Strict Mode, and some
   * hot-reload setups) run mount -> cleanup -> mount; this engine instance persists
   * across that cycle via a ref, but stop()'s side effects don't reverse themselves
   * otherwise, and start*() methods get called again on the remount.
   */
  private ensureCoordinator(): TabCoordinator {
    if (this.stopped) {
      this.coordinator = new TabCoordinator()
      this.attachReconnectListeners()
      this.stopped = false
    }
    return this.coordinator
  }

  /** Pushes the outbox, then pulls every enabled collection. Skipped on non-leader tabs. */
  private async syncTick(): Promise<void> {
    if (!this.ensureCoordinator().isLeader()) {
      return
    }
    await this.syncOnce()
    for (const collection of Object.keys(this.options.pluginOptions.collections ?? {})) {
      await this.pull(collection)
    }
    for (const global of Object.keys(this.options.pluginOptions.globals ?? {})) {
      await this.pullGlobal(global)
    }
  }

  /** True when this tab is the elected leader; non-leaders skip background sync ticks. */
  isLeader(): boolean {
    return this.ensureCoordinator().isLeader()
  }

  async pull(collection: string, ids?: string[]): Promise<void> {
    const endpoint = this.options.pullEndpoint ?? DEFAULT_PULL_ENDPOINT
    const table = this.options.db[collection]
    if (!table) {
      return
    }

    beginSyncActivity()
    try {
      const since = ids ? undefined : await getPullCursor(this.options.db, collection)

      const url = new URL(
        endpoint,
        typeof window === 'undefined' ? 'http://localhost' : window.location.origin,
      )
      url.searchParams.set('collection', collection)
      if (since) {
        url.searchParams.set('since', since)
      }

      let res: Response
      try {
        res = await this.fetchImpl(url.toString(), { credentials: 'include' })
        reportNetworkSuccess()
      } catch {
        reportNetworkFailure()
        return
      }
      if (!res.ok) {
        return
      }

      const { docs } = (await res.json()) as { docs: SyncedRecord[] }
      const timestamp = new Date().toISOString()
      let maxUpdatedAt = since

      await this.options.db.transaction('rw', table, async () => {
        for (const doc of docs) {
          await table.put({ ...doc, last_synced_at: timestamp, sync_status: 'synced' })
          const updatedAt = doc.updatedAt as string | undefined
          if (updatedAt && (!maxUpdatedAt || updatedAt > maxUpdatedAt)) {
            maxUpdatedAt = updatedAt
          }
        }
      })

      if (maxUpdatedAt && maxUpdatedAt !== since) {
        await setPullCursor(this.options.db, collection, maxUpdatedAt)
      }

      await Promise.all(
        docs.map((doc) => cacheRecordMedia(this.options.db, this.options.pluginOptions, collection, doc, this.fetchImpl)),
      )
    } finally {
      endSyncActivity()
    }
  }

  /**
   * Pulls a global's current server value into its `global_<slug>` Dexie table, keyed
   * by the slug itself (globals have no `id`). Read-only — there's no offline-push
   * endpoint for globals yet, so an edit made while online just reaches the server
   * directly over the network as normal; this exists so a document view can show the
   * cached value immediately (see `LocalFirstDocumentSync`) without waiting on it.
   */
  async pullGlobal(slug: string): Promise<void> {
    const endpoint = this.options.globalPullEndpoint ?? DEFAULT_GLOBAL_PULL_ENDPOINT
    const table = this.options.db[`global_${slug}`]
    if (!table) {
      return
    }

    beginSyncActivity()
    try {
      const url = new URL(
        endpoint,
        typeof window === 'undefined' ? 'http://localhost' : window.location.origin,
      )
      url.searchParams.set('global', slug)

      let res: Response
      try {
        res = await this.fetchImpl(url.toString(), { credentials: 'include' })
        reportNetworkSuccess()
      } catch {
        reportNetworkFailure()
        return
      }
      if (!res.ok) {
        return
      }

      const { doc } = (await res.json()) as { doc: null | Record<string, unknown> }
      if (!doc) {
        return
      }

      await table.put({ ...doc, id: slug, last_synced_at: new Date().toISOString(), sync_status: 'synced' })
    } finally {
      endSyncActivity()
    }
  }

  /** Runs the configured GC pass (tombstone retention + frequency/size-based eviction) once. */
  async runGcOnce(): Promise<void> {
    await runGc(this.options.db, this.options.pluginOptions)
  }

  /** Schedules runGcOnce() on an interval; only the leader tab actually runs it. */
  startGc(intervalMs = 10 * 60 * 1000): void {
    const coordinator = this.ensureCoordinator()
    this.gcHandle = setInterval(() => {
      if (coordinator.isLeader()) {
        void this.runGcOnce()
      }
    }, intervalMs)
  }

  /** Pushes the outbox and pulls every enabled collection on an interval — a tick is a full sync round-trip, not just a pull. */
  startPolling(): void {
    const transport = this.options.pluginOptions.sync?.pullTransport
    if (!transport || transport.type !== 'polling') {
      return
    }
    this.ensureCoordinator()
    const intervalMs = transport.intervalMs ?? 30_000
    this.pollHandle = setInterval(() => void this.syncTick(), intervalMs)
  }

  startWebsocket(): void {
    const transport = this.options.pluginOptions.sync?.pullTransport
    if (!transport || transport.type !== 'websocket') {
      return
    }
    const coordinator = this.ensureCoordinator()
    this.unsubscribeWebsocket = transport.connect(({ collection, ids }) => {
      if (coordinator.isLeader()) {
        void this.pull(collection, ids)
      }
    })
  }

  stop(): void {
    if (this.pollHandle) {
      clearInterval(this.pollHandle)
    }
    if (this.gcHandle) {
      clearInterval(this.gcHandle)
    }
    this.unsubscribeWebsocket?.()
    this.unsubscribeConnectionStatus?.()
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.handleOnline)
    }
    this.coordinator.destroy()
    this.stopped = true
  }

  async syncOnce(): Promise<SyncPushResponse | undefined> {
    const maxBatchSize = this.options.pluginOptions.maxBatchSize ?? 50
    const pending = await this.options.db.outbox.limit(maxBatchSize).toArray()
    if (pending.length === 0) {
      return undefined
    }

    const items: SyncBatchItem[] = []
    for (const entry of pending) {
      const table = this.options.db[entry.collection]
      const current = table ? await table.get(entry.id) : undefined
      items.push({
        id: entry.id,
        base_sync_version: current?.sync_version ?? current?.base_sync_version,
        collection: entry.collection,
        data: entry.data,
        op: entry.op,
      })
    }

    const endpoint = this.options.pushEndpoint ?? DEFAULT_PUSH_ENDPOINT
    const body: SyncPushRequest = { batchId: createId(), items }

    beginSyncActivity()
    try {
      let res: Response
      try {
        res = await this.fetchImpl(endpoint, {
          body: JSON.stringify(body),
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          method: 'POST',
        })
        reportNetworkSuccess()
      } catch {
        reportNetworkFailure()
        return undefined
      }

      if (!res.ok) {
        return undefined
      }

      const response = (await res.json()) as SyncPushResponse
      await this.applyResponse(pending, response)

      if (this.options.pluginOptions.sync?.pullAfterPush) {
        for (const hint of response.pull) {
          await this.pull(hint.collection, hint.ids)
        }
      }

      return response
    } finally {
      endSyncActivity()
    }
  }
}

export const createSyncEngine = (options: SyncEngineOptions): SyncEngine => new SyncEngine(options)
