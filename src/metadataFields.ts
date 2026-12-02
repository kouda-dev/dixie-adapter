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
 * Visual-only indicator of whether this record's last offline sync round-trip actually
 * succeeded. Starts `false` (nothing has round-tripped yet) and is only ever written by
 * the sync endpoint itself (see server/syncEndpoints.ts) — never by a generic hook — so
 * plain admin-panel/API edits don't accidentally flip it:
 *   - true  — the push that last touched this record succeeded cleanly.
 *   - false — a local client change is pending push, the push failed, or it hit an
 *             unresolved conflict.
 */
export const syncedField: CheckboxField = {
  name: 'synced',
  type: 'checkbox',
  admin: {
    description: "True only while this record's last offline push round-trip succeeded cleanly.",
    readOnly: true,
  },
  defaultValue: false,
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
