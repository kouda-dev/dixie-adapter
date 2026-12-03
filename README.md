# payload-plugin-dexie-adapter

Offline-first sync for [Payload CMS](https://payloadcms.com) collections and globals, backed by [Dexie.js](https://dexie.org) (IndexedDB). Enable a collection in the plugin config and it gets a local cache, an outbox-based push/pull sync engine, conflict resolution, and (optionally) an admin panel that keeps working when the network doesn't.

## What it does

- **Local-first reads/writes.** Enabled collections/globals get mirrored into IndexedDB. Reads and writes go through the local cache first; a background sync engine pushes pending changes and pulls remote ones.
- **Conflict resolution.** Per-collection, per-field strategies (`client-wins`, `server-wins`, `last-write-wins`, `manual`) resolve concurrent edits when a client's `base_sync_version` is stale.
- **Soft-delete via Payload's native trash.** Deletes (online or offline) move documents to trash instead of removing them, using the same mechanism as the admin panel's own Delete action.
- **Ownership scoping.** Mark a collection as user-owned so only the current user's records are cached and synced locally.
- **Media caching.** Optionally cache a document's own binary (for upload-enabled collections) for offline access.
- **Garbage collection.** Evict synced+deleted tombstones past a retention window, or cap a table's size/entry count.
- **Admin panel offline support** *(opt-in via `adminOffline`)*:
  - The admin panel's own create/update/delete/find requests fall back to the local cache when the network fails, instead of erroring and stalling the UI.
  - The Edit view's data is backfilled from the local cache on a genuine cache miss (e.g. a navigation that happened offline), without disturbing an already-successful load.
  - A "Show local cache" toggle in the List view's filter-bar menu swaps the real table for one sourced entirely from the local Dexie cache — useful for inspecting what's actually cached, or browsing fully offline.
  - A floating connection-status widget shows online/offline/syncing state.

## Installation

```sh
npm install payload-plugin-dexie-adapter
# or
pnpm add payload-plugin-dexie-adapter
```

Peer dependencies: `payload` and `@payloadcms/ui` (both `^3.94.2`).

## Usage

### 1. Register the plugin

```ts
// payload.config.ts
import { dexieAdapter } from 'payload-plugin-dexie-adapter'
import { buildConfig } from 'payload'

export default buildConfig({
  // ...
  plugins: [
    dexieAdapter({
      collections: {
        posts: true,
        // or with per-collection overrides:
        notes: {
          ownership: true,
          conflictResolution: 'last-write-wins',
        },
      },
      globals: {
        siteSettings: true,
      },
      adminOffline: true, // opt-in: see "Admin panel offline support" above
    }),
  ],
})
```

### 2. Wrap your frontend with the client provider

The plugin can't import your app's `@payload-config` alias itself, so wrap whatever layout renders your app with `<DexieProvider>`, passing it your already-resolved config:

```tsx
// app/layout.tsx
import config from '@payload-config'
import { DexieProvider } from 'payload-plugin-dexie-adapter/rsc'

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html>
      <body>
        <DexieProvider config={config}>{children}</DexieProvider>
      </body>
    </html>
  )
}
```

(The admin panel wires up its own provider automatically when `adminOffline: true`.)

### 3. Use the local-first API from client components

```tsx
'use client'
import { useDexie, useDexieLiveQuery } from 'payload-plugin-dexie-adapter/client'

function PostList() {
  const { localCreate, localFind } = useDexie()

  const posts = useDexieLiveQuery((db) => db.posts.toCollection().toArray())

  return (
    <ul>
      {posts?.map((post) => (
        <li key={post.id}>{post.title}</li>
      ))}
    </ul>
  )
}
```

`useDexie()` also exposes `localFindByID`, `localUpdate`, `localDelete`, the raw Dexie `db` instance (for `useDexieLiveQuery`/Dexie's own `liveQuery`), and the `SyncEngine` (`engine.pull()`, `engine.syncOnce()`, `engine.startPolling()`, ...).

## Configuration reference

All of `conflictResolution`, `gc`, and `media` can be set at three layers — plugin-wide `defaults`, a specific collection/global, or one field on it — each overriding the one above.

```ts
dexieAdapter({
  collections: {
    posts: {
      ownership: true, // or a full OwnershipConfig
      conflictResolution: 'manual',
      fields: {
        title: { conflictResolution: 'server-wins' },
      },
      gc: { maxEntries: 500, tombstoneRetentionMs: 7 * 24 * 60 * 60 * 1000 },
      media: { enabled: true, maxBytes: 5_000_000 },
    },
  },
  globals: { siteSettings: true },
  defaults: { conflictResolution: 'last-write-wins' },
  adminOffline: true,
  dbName: 'my-app',
  version: 1, // bump when your synced collections/fields/indexes change shape
  maxBatchSize: 50,
  sync: {
    pullAfterPush: true,
    pullTransport: { type: 'polling', intervalMs: 30_000 },
    // or: { type: 'websocket', connect: (onMessage) => () => void }
    // or: { type: 'none' }
  },
  disabled: false,
})
```

See `src/types.ts` for the full `DexieAdapterConfig` type and doc comments on every option.

## How sync works

- Local writes go into an `outbox` table and apply optimistically to the local cache (`synced: false` until confirmed).
- The sync engine periodically (or on reconnect) pushes the outbox to `/api/dexie-sync/push` and pulls changes from `/api/dexie-sync/pull` (collections) / `/api/dexie-sync/pull-global` (globals, read-only — there's no offline-push path for globals yet).
- `synced` is only ever `true` on the server if the document is simply what it is — the server's own copy of a record is always authoritative. `false` is meaningful only on a client's local copy: pending, failed, or in conflict.
- A `TabCoordinator` elects one browser tab as the sync "leader" across tabs sharing a database, so only one tab runs the polling/websocket loop.

## Known limitations

- `adminOffline`'s fetch interception is best-effort: it depends on matching Payload's current REST contract and the request patterns the admin SPA is observed to make, not a guaranteed-stable integration surface.
- The local-cache list view in the admin panel doesn't reproduce column selection — its expanded row detail always shows every cached field, not just the selected columns.
- Globals support pull (read) but not an offline push path yet; a global edit made while offline reaches the server directly over the network like normal, once reconnected.
- Hiding the real table when the local-cache view is toggled on relies on a scoped CSS rule targeting Payload's internal `.collection-list__tables` class — it could need adjusting on a future `@payloadcms/ui` version.

## Development

```sh
pnpm install
pnpm dev          # runs the dev app (Payload admin + a minimal frontend) at localhost:3000
pnpm test:int     # integration tests (dev/int.spec.ts), against a real Mongo instance
pnpm build        # compiles src/ to dist/
```

## License

MIT
