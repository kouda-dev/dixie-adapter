import type { Access } from 'payload'

import type { OwnershipFilter, SyncEntityConfig } from './types.js'

import { getOwnershipFieldName, normalizeEntityConfig } from './config.js'

/** Default ownership predicate: the document's owner field must equal the requesting user's id. */
export const defaultOwnershipFilter = (field: string): OwnershipFilter => {
  return ({ req }) => (req.user ? { [field]: { equals: req.user.id } } : false)
}

/** Resolves the effective ownership predicate for a collection/global, honoring a custom `filter` if given. */
export const getOwnershipFilter = (
  entityConfig: boolean | SyncEntityConfig | undefined,
): OwnershipFilter | undefined => {
  const field = getOwnershipFieldName(entityConfig)
  if (!field) {
    return undefined
  }
  const entity = normalizeEntityConfig(entityConfig)
  const customFilter = typeof entity.ownership === 'object' ? entity.ownership.filter : undefined
  return customFilter ?? defaultOwnershipFilter(field)
}

/**
 * Applies an ownership predicate to `collection.access.read`/`access.update`, composing with
 * whatever access control the collection already defines. The predicate itself is injectable
 * (see `OwnershipConfig.filter`) so consumers can implement role-based bypasses, team/multi-owner
 * schemes, or anything else — `defaultOwnershipFilter` above is just the out-of-the-box behavior.
 */
export const withOwnershipFilter = (existing: Access | undefined, filter: OwnershipFilter): Access => {
  return async (args) => {
    const base = existing ? await existing(args) : true
    if (base === false) {
      return false
    }

    const { req } = args
    if (!req.user) {
      return false
    }

    const constraint = await filter({ req })
    if (constraint === false) {
      return false
    }
    if (constraint === true) {
      return base
    }

    return base === true ? constraint : { and: [base, constraint] }
  }
}
