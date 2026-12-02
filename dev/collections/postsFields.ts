import type { Field } from 'payload'

/**
 * Shared between payload.config.ts (the actual collection) and dexieConfig.ts (to
 * derive which fields the local Dexie schema should index) — one source of truth for
 * `index: true`, same as fields themselves are shared via dexieConfig.ts's `dexieOptions`.
 */
export const postsFields: Field[] = [
  { name: 'title', type: 'text', index: true },
  { name: 'author', type: 'relationship', relationTo: 'users' },
  { name: 'coverImage', type: 'upload', relationTo: 'media' },
]
