import type { DexieAdapterConfig } from 'payload-plugin-dexie-adapter'

/**
 * Passed to both the `dexieAdapter` plugin (server) and read back automatically by
 * the server `<DexieProvider>` (via `config.custom.dexieAdapter`) — one source of
 * truth, no duplication needed on the client side.
 */
export const dexieOptions: DexieAdapterConfig = {
  adminOffline: true,
  collections: {
    media: {
      // The collection itself is upload-enabled; this caches each record's own file
      // (not a field referencing a separate upload collection) — see client/media.ts.
      media: { enabled: true, maxBytes: 5_000_000 },
    },
    posts: {
      conflictResolution: 'manual',
      fields: {
        coverImage: { media: { enabled: true, maxBytes: 2_000_000 } },
        title: { conflictResolution: 'server-wins' },
      },
      gc: { maxEntries: 200 },
      ownership: { field: 'author' },
    },
  },
  dbName: 'dexie-adapter-demo',
  defaults: {
    conflictResolution: 'server-wins',
    gc: { tombstoneRetentionMs: 7 * 24 * 60 * 60 * 1000 },
  },
  sync: {
    pullAfterPush: true,
    pullTransport: { intervalMs: 30_000, type: 'polling' },
  },
}
