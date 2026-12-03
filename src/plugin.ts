import type { CollectionBeforeChangeHook, Config, GlobalBeforeChangeHook } from 'payload'

import type { DexieAdapterConfig } from './types.js'

import { getOwnershipFilter, withOwnershipFilter } from './accessControl.js'
import { getEntityConfig } from './config.js'
import { customIdField, syncedField, syncMetaFields, syncVersionField } from './metadataFields.js'
import { dexieBatchCollection } from './server/batchCollection.js'
import { createGlobalPullHandler, createPullHandler, createPushHandler } from './server/syncEndpoints.js'

// `synced` is deliberately NOT touched here — only the sync endpoint writes it (see
// server/syncEndpoints.ts), so a plain admin-panel/API edit neither sets nor clears it.
const bumpCollectionSyncVersion: CollectionBeforeChangeHook = ({ data, originalDoc }) => {
  data.sync_version = ((originalDoc?.sync_version as number) ?? 0) + 1
  return data
}

const bumpGlobalSyncVersion: GlobalBeforeChangeHook = ({ data, originalDoc }) => {
  data.sync_version = ((originalDoc?.sync_version as number) ?? 0) + 1
  return data
}

export const dexieAdapter =
  (pluginOptions: DexieAdapterConfig) =>
    (config: Config): Config => {
      config.collections ??= []
      config.globals ??= []
      config.endpoints ??= []

      // Always present so the schema stays consistent regardless of `disabled`.
      config.collections.push(dexieBatchCollection)

      for (const slug of Object.keys(pluginOptions.collections ?? {})) {
        const entityConfig = getEntityConfig(pluginOptions, 'collections', slug)
        if (!entityConfig) {
          continue
        }

        const collection = config.collections.find((c) => c.slug === slug)
        if (!collection) {
          continue
        }

        // Upload-enabled collections are supported: Payload's own filename/mimeType/url/
        // filesize fields sync like any other field, and the actual binary can be cached
        // offline by turning on entity-level `media: { enabled: true }` for this collection
        // (see client/media.ts's `cacheRecordMedia`, which caches `record.url` directly
        // when the collection itself is upload-enabled, rather than a nested field's url).

        if (!collection.fields.some((field) => 'name' in field && field.name === 'id')) {
          collection.fields.unshift(customIdField)
        }
        collection.fields.push(...syncMetaFields)
        collection.hooks ??= {}
        collection.hooks.beforeChange = [
          bumpCollectionSyncVersion,
          ...(collection.hooks.beforeChange ?? []),
        ]

        // Soft-delete via Payload's native trash feature: the admin panel's Delete action
        // (and any other caller) now moves documents to trash instead of removing them —
        // Payload auto-detects a `deletedAt`-setting update as a trash attempt and checks
        // it against `access.delete`, and the list view/local API exclude trashed docs by
        // default. The sync endpoint's `delete` op uses the same mechanism (see
        // server/syncEndpoints.ts), so admin deletes and offline-client deletes converge
        // on one tombstone format rather than the plugin reimplementing its own.
        collection.trash = true

        const ownershipFilter = getOwnershipFilter(entityConfig)
        collection.access ??= {}
        if (ownershipFilter) {
          collection.access.read = withOwnershipFilter(collection.access.read, ownershipFilter)
          collection.access.update = withOwnershipFilter(collection.access.update, ownershipFilter)
        }

        collection.admin ??= {}
        if (collection.admin.defaultColumns) {
          if (!collection.admin.defaultColumns.includes(syncedField.name)) {
            collection.admin.defaultColumns.push(syncedField.name)
          }
          if (!collection.admin.defaultColumns.includes(syncVersionField.name)) {
            collection.admin.defaultColumns.push(syncVersionField.name)
          }
        }

        // Opt-in alongside `adminOffline`: overlays the local Dexie copy onto the
        // native Edit view's data (see LocalFirstDocumentSync), and adds a "Show local
        // cache" toggle to the List view's filter-bar "..." menu (LocalViewToggleButton
        // — there's no supported slot inside the title's own button row) that swaps
        // the real table for a collapsible one sourced from the local Dexie cache
        // (LocalCacheListView, registered right above the table).
        if (pluginOptions.adminOffline && !pluginOptions.disabled) {
          collection.admin.components ??= {}
          collection.admin.components.edit ??= {}
          collection.admin.components.edit.beforeDocumentControls = [
            ...(collection.admin.components.edit.beforeDocumentControls ?? []),
            'payload-plugin-dexie-adapter/client#LocalFirstDocumentSync',
          ]
          collection.admin.components.listMenuItems = [
            ...(collection.admin.components.listMenuItems ?? []),
            'payload-plugin-dexie-adapter/client#LocalViewToggleButton',
          ]
          collection.admin.components.beforeListTable = [
            ...(collection.admin.components.beforeListTable ?? []),
            'payload-plugin-dexie-adapter/client#LocalCacheListView',
          ]
        }
      }

      for (const slug of Object.keys(pluginOptions.globals ?? {})) {
        const entityConfig = getEntityConfig(pluginOptions, 'globals', slug)
        if (!entityConfig) {
          continue
        }

        const global = config.globals.find((g) => g.slug === slug)
        if (!global) {
          continue
        }

        // Globals are singletons — no `trash` support, no deletedAt; just the version counter.
        global.fields.push(syncVersionField)
        global.hooks ??= {}
        global.hooks.beforeChange = [bumpGlobalSyncVersion, ...(global.hooks.beforeChange ?? [])]

        if (pluginOptions.adminOffline && !pluginOptions.disabled) {
          global.admin ??= {}
          global.admin.components ??= {}
          global.admin.components.elements ??= {}
          global.admin.components.elements.beforeDocumentControls = [
            ...(global.admin.components.elements.beforeDocumentControls ?? []),
            'payload-plugin-dexie-adapter/client#LocalFirstDocumentSync',
          ]
        }
      }

      // Stashed so the server-side <DexieProvider> (payload-plugin-dexie-adapter/rsc) can read these
      // options back off the resolved config, without the app needing to redeclare them.
      config.custom = { ...config.custom, dexieAdapter: pluginOptions }

      if (pluginOptions.disabled) {
        return config
      }

      config.endpoints.push(
        { handler: createPushHandler(pluginOptions), method: 'post', path: '/dexie-sync/push' },
        { handler: createPullHandler(), method: 'get', path: '/dexie-sync/pull' },
        { handler: createGlobalPullHandler(), method: 'get', path: '/dexie-sync/pull-global' },
      )

      // Floating connection-status widget, rendered globally across every admin page
      // (not just the dashboard) via the root `header` component slot.
      config.admin ??= {}
      config.admin.components ??= {}
      config.admin.components.header = [
        ...(config.admin.components.header ?? []),
        'payload-plugin-dexie-adapter/client#ConnectionStatusWidget',
      ]

      // Opt-in: makes the admin panel's own create/update/delete/find requests for
      // synced collections fall back to the local Dexie cache on a network failure,
      // instead of erroring and stalling the UI (see client/adminOfflineSync.ts), and
      // powers LocalFirstDocumentSync/LocalCacheListView above. All of these read the
      // Dexie context via useDexie(), so the admin tree needs its own <DexieProvider> —
      // Payload's own generated admin layout can't be edited to add one by hand, but
      // `admin.components.providers` is exactly Payload's supported hook for this: it
      // wraps the whole admin tree, the same way the app's own frontend layout wraps
      // itself with <DexieProvider> manually (see dev/app/(frontend)/layout.tsx).
      if (pluginOptions.adminOffline) {
        config.admin.components.providers = [
          ...(config.admin.components.providers ?? []),
          'payload-plugin-dexie-adapter/rsc#DexieProvider',
        ]
        config.admin.components.header.push('payload-plugin-dexie-adapter/rsc#AdminOfflineSync')
      }

      return config
    }
