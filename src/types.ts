import type { CollectionSlug, GlobalSlug, PayloadRequest, Where } from 'payload'

/** Local synchronization state of a record in the Dexie cache. */
export type SyncStatus = 'conflict' | 'error' | 'pending' | 'synced'

/** Injected into every synced collection/global on both server and client. */
export type SyncMetaFields = {
  /** Read-frequency counter, bumped by the local API on every read; feeds frequency-based GC. */
  access_count?: number
  /** sync_version the client had when it started its pending edit; used by the server to detect conflicts. */
  base_sync_version?: number
  /** Payload's native trash timestamp — set when the document is soft-deleted. */
  deletedAt?: null | string
  last_accessed_at?: null | string
  last_synced_at?: null | string
  /** Client-incremented counter bumped on every local edit, independent of server sync_version. */
  local_rev?: number
  sync_error?: null | string
  sync_status?: SyncStatus
  sync_version?: number
  /**
   * Visual-only indicator of whether a record is in sync with the server. Defaults to
   * (and always stays) true on the server — a server document is by definition its own
   * authoritative state, regardless of how it got there. False is meaningful only on an
   * offline client's local Dexie copy: set on every local write, and whenever a push for
   * that record fails or hits an unresolved conflict; set back to true once a push for it
   * succeeds. A failed/conflicting push never writes `false` back to the server document.
   * Distinct from `sync_status`, the client's richer local 4-state enum.
   */
  synced?: boolean
}

/**
 * How to resolve a conflict between a client's pending change and the server's
 * current state of the same record (same base_sync_version mismatch).
 */
export type ConflictResolutionStrategy =
  | 'client-wins'
  | 'last-write-wins'
  | 'manual'
  | 'server-wins'

/** Garbage-collection policy for the local Dexie cache of a collection/global (or one field). */
export type GCConfig = {
  /** Keep at most this many records; evicts the least-recently/frequently-used synced ones beyond it. */
  maxEntries?: number
  /** Keep the table's estimated local storage under this many bytes (approximate: JSON size). */
  maxStorageBytes?: number
  /** Permanently discard synced+soft-deleted tombstones once they're older than this many ms. */
  tombstoneRetentionMs?: number
}

/** Whether/how a field's binary payload (image, file, etc.) is cached offline in Dexie. */
export type MediaFieldConfig = {
  /** Cache this field's blob data locally for offline access. Off by default. */
  enabled?: boolean
  /** Skip caching blobs larger than this many bytes. */
  maxBytes?: number
}

/**
 * The set of options that can be set at any of the three config layers: plugin-wide
 * defaults, a specific collection/global, or one field on that collection/global.
 * Each layer overrides the one above it; object-valued options (gc, media) are
 * shallow-merged across layers rather than fully replaced.
 */
export type SyncOverridable = {
  conflictResolution?: ConflictResolutionStrategy
  gc?: GCConfig
  media?: MediaFieldConfig
}

/**
 * Server-side ownership predicate used for `collection.access.read`/`access.update`.
 * Return `false` to deny outright, `true` to allow unconditionally (e.g. an admin
 * role bypassing ownership), or a `Where` query scoping the result set.
 */
export type OwnershipFilter = (args: {
  req: PayloadRequest
}) => boolean | Promise<boolean | Where> | Where

export type OwnershipConfig = {
  /** Field on the document that holds the owning user's id (or relationship). Defaults to 'owner'. */
  field?: string
  /**
   * Overrides the default `{[field]: {equals: req.user.id}}` access predicate — use this
   * for role-based bypasses, team/multi-owner schemes, or any other ownership logic.
   */
  filter?: OwnershipFilter
  /** Client-side predicate selecting which locally-cached records belong to the current user. Defaults to `doc[field] === userId`. */
  localFilter?: (doc: Record<string, unknown>, userId: string) => boolean
  /** Client-side data to stamp onto a newly created record. Defaults to `{[field]: userId}`. */
  stamp?: (userId: string) => Record<string, unknown>
}

export type SyncEntityConfig = {
  /** Per-field overrides of conflictResolution/gc/media for this collection/global. */
  fields?: Record<string, SyncOverridable>
  /**
   * Marks this collection as owned data: only the authenticated user's own documents
   * are kept in the local Dexie cache and synced.
   */
  ownership?: boolean | OwnershipConfig
} & SyncOverridable

export type PullTransportConfig =
  | {
      /** Caller-supplied adapter: this package has no opinion on the transport (socket.io, SSE, etc). */
      connect: (onMessage: (payload: { collection: string; ids?: string[] }) => void) => () => void
      type: 'websocket'
    }
  | { intervalMs?: number; type: 'polling' }
  | { type: 'none' }

export type SyncTransportConfig = {
  /** Always pull once right after a push completes, regardless of the chosen pullTransport. */
  pullAfterPush?: boolean
  pullTransport?: PullTransportConfig
}

export type DexieAdapterConfig = {
  /**
   * Makes the Payload admin panel itself offline-resilient for synced collections:
   * a floating widget installs a global fetch interceptor so that when the admin
   * panel's own create/update/delete/find requests fail at the network level, the
   * equivalent operation runs against the local Dexie cache instead (queued for the
   * sync endpoint later) and a response mimicking Payload's REST contract is returned,
   * rather than the request erroring and the admin UI stalling.
   *
   * Off by default — this is a bigger, more approximate behavior change than anything
   * else the plugin does: it depends on matching Payload's REST response shape, and
   * only covers the request patterns the admin SPA is actually observed to make.
   */
  adminOffline?: boolean
  /** Collections to make available offline-first through the local Dexie cache. */
  collections?: Partial<Record<CollectionSlug, boolean | SyncEntityConfig>>
  /** Name of the local Dexie database. Defaults to 'dexie'. */
  dbName?: string
  /** General config applied to every collection/global/field unless overridden at a more specific layer. */
  defaults?: SyncOverridable
  disabled?: boolean
  /** Globals to make available offline-first. */
  globals?: Partial<Record<GlobalSlug, boolean | SyncEntityConfig>>
  /** Max number of outbox entries sent per sync batch. Defaults to 50. */
  maxBatchSize?: number
  sync?: SyncTransportConfig
  /**
   * Dexie schema version. Bump this whenever your `collections`/`globals`/`indexes`
   * config changes shape (e.g. a new synced collection, a new indexed field) — Dexie
   * otherwise auto-migrates with a console warning instead of a clean versioned upgrade.
   * Defaults to 1.
   */
  version?: number
}

export type SyncBatchItem = {
  base_sync_version?: number
  collection: string
  data?: Record<string, unknown>
  id: string
  op: 'create' | 'delete' | 'update'
}

export type SyncBatchItemResult = {
  conflictFields?: string[]
  error?: string
  id: string
  resolvedData?: Record<string, unknown>
  status: 'conflict' | 'error' | 'synced'
  sync_version?: number
}

export type SyncPushRequest = {
  /** Idempotency key for the whole batch; replays with the same key return the cached result. */
  batchId: string
  items: SyncBatchItem[]
}

export type SyncPullHint = {
  collection: string
  /** Specific ids that changed, when known; omitted means "re-pull your filtered query window". */
  ids?: string[]
}

export type SyncPushResponse = {
  pull: SyncPullHint[]
  results: SyncBatchItemResult[]
}
