import type { CheckboxField, Field, NumberField } from 'payload'

import { createRecordId } from './id.js'

export { normalizeEntityConfig } from './config.js'

/**
 * Payload defaults to Mongo ObjectIds; offline-first creates need a client-generated
 * id to exist before any server round-trip, so synced collections must use a custom
 * text id instead of the database-native one. Generated with cuid2 (see id.ts) since
 * client devices and the server all mint ids independently, with no coordination.
 */
export const customIdField: Field = {
  name: 'id',
  type: 'text',
  admin: {
    readOnly: true
  },
  defaultValue: () => createRecordId(),
  required: true,
  unique: true
}

/**
 * `deletedAt` must be a genuine top-level field (not nested in a group/collapsible):
 * Payload's own collection sanitizer only scans the top-level fields array — not
 * recursively into structural fields — to decide whether a `trash`-enabled collection
 * already defines its own `deletedAt`. Nesting it would make Payload auto-inject a
 * second, hidden `deletedAt` and collide. It still renders in the sidebar, just as a
 * standalone field next to the "Sync Metadata" group rather than inside it.
 */
export const deletedAtField: Field = {
  name: 'deletedAt',
  type: 'date',
  admin: {
    description: 'Set by Payload when the document is moved to trash (soft-deleted).',
    position: 'sidebar',
    readOnly: true,
  },
  index: true,
}

/** Bumped by the server on every write; present on both collections and globals. */
export const syncVersionField: NumberField = {
  name: 'sync_version',
  type: 'number',
  admin: {
    description: 'Incremented by the server on every write.',
    readOnly: true,
  },
  defaultValue: 0,
  index: true,
}

/**
 * Visual-only indicator of whether a record is in sync with the server. A document
 * that exists in the server database is, by definition, the authoritative version of
 * itself — so it defaults to (and always stays) `true` there, whether created via a
 * sync push, the admin panel, or any other API call. `false` is a meaningful state only
 * on an offline client's *local* copy (see client/api.ts, client/syncEngine.ts), where
 * it marks a record that has local changes not yet confirmed by the server, or a push
 * that failed or hit an unresolved conflict. It never gets written back to the server
 * as `false` — a failed/conflicting push leaves the server document untouched instead.
 */
export const syncedField: CheckboxField = {
  name: 'synced',
  type: 'checkbox',
  admin: {
    description: 'Always true on the server; a local offline client may show this false until its pending changes are confirmed.',
    readOnly: true,
  },
  defaultValue: true,
}

/** Visually groups the sync fields that *can* live inside a structural field (see note above). */
export const syncMetaGroupField: Field = {
  type: 'collapsible',
  admin: { initCollapsed: false, position: 'sidebar' },
  fields: [syncVersionField, syncedField],
  label: 'Sync Metadata',
}

/**
 * Fields injected into every collection enabled for offline sync. createdAt/updatedAt
 * are left to Payload's native timestamps. Globals don't support `trash` or sync pushes
 * (there's nothing to delete, and the push protocol is collection-only), so they only
 * get `syncVersionField` directly — see plugin.ts.
 */
export const syncMetaFields: Field[] = [syncMetaGroupField, deletedAtField]
