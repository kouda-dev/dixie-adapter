/**
 * A small, local evaluator for Payload `Where` clauses, plus a decoder for the
 * bracket-notation querystring Payload's admin panel sends them as (e.g.
 * `where[or][0][id][equals]=abc`). Used to resolve which locally-cached docs a bulk
 * admin action ("select all matching filter" + delete/edit) applies to, when offline.
 * Supports the common operators; an unsupported operator excludes the doc rather than
 * including it, so a bulk action under-selects instead of over-selecting.
 */
export type WhereClause = Record<string, unknown>

const coerce = (value: unknown): string => {
  if (value === null || value === undefined) {
    return ''
  }
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value)
  }
  // Objects/arrays (e.g. relationships) don't have a meaningful primitive comparison here.
  return ''
}

const matchesCondition = (value: unknown, operator: string, target: unknown): boolean => {
  switch (operator) {
    case 'contains':
      return typeof value === 'string' && typeof target === 'string'
        ? value.toLowerCase().includes(target.toLowerCase())
        : false
    case 'equals':
      return coerce(value) === coerce(target)
    case 'exists':
      return target ? value !== undefined && value !== null : value === undefined || value === null
    case 'greater_than':
      return Number(value) > Number(target)
    case 'greater_than_equal':
      return Number(value) >= Number(target)
    case 'in':
      return Array.isArray(target) && target.some((t) => coerce(t) === coerce(value))
    case 'less_than':
      return Number(value) < Number(target)
    case 'less_than_equal':
      return Number(value) <= Number(target)
    case 'not_equals':
      return coerce(value) !== coerce(target)
    case 'not_in':
      return Array.isArray(target) && !target.some((t) => coerce(t) === coerce(value))
    default:
      return false
  }
}

export const matchesWhere = (doc: Record<string, unknown>, where: undefined | WhereClause): boolean => {
  if (!where) {
    return true
  }
  if (Array.isArray(where.and)) {
    return (where.and as WhereClause[]).every((clause) => matchesWhere(doc, clause))
  }
  if (Array.isArray(where.or)) {
    return (where.or as WhereClause[]).some((clause) => matchesWhere(doc, clause))
  }
  return Object.entries(where).every(([field, condition]) => {
    if (field === 'and' || field === 'or' || typeof condition !== 'object' || condition === null) {
      return field === 'and' || field === 'or'
    }
    return Object.entries(condition as Record<string, unknown>).every(([operator, target]) =>
      matchesCondition(doc[field], operator, target),
    )
  })
}

/**
 * Recognizes the extremely common "bulk-selected these specific rows" shape —
 * `{ id: { in: [...] } }`, `{ id: { equals: x } }`, or an `or` array of per-row
 * `{ id: { equals: x } }` clauses — and reduces it to a plain id list. When this
 * succeeds, callers can do an indexed Dexie primary-key lookup (`bulkGet`/`get`)
 * instead of a full-table scan through `matchesWhere`. Returns undefined for any
 * `where` clause that isn't just a set of ids (e.g. "select all matching this
 * filter"), which still needs the general predicate-based evaluation.
 */
export const extractIdsFromWhere = (where: undefined | WhereClause): string[] | undefined => {
  if (!where) {
    return undefined
  }

  const idCondition = where.id as Record<string, unknown> | undefined
  if (idCondition && typeof idCondition === 'object') {
    if (Array.isArray(idCondition.in)) {
      return idCondition.in.map(String)
    }
    if ('equals' in idCondition && Object.keys(where).length === 1) {
      return [String(idCondition.equals)]
    }
  }

  if (Array.isArray(where.or) && Object.keys(where).length === 1) {
    const ids: string[] = []
    for (const clause of where.or as WhereClause[]) {
      const keys = Object.keys(clause)
      const clauseIdCondition = clause.id as Record<string, unknown> | undefined
      if (keys.length !== 1 || !clauseIdCondition || !('equals' in clauseIdCondition)) {
        return undefined
      }
      ids.push(String(clauseIdCondition.equals))
    }
    return ids
  }

  return undefined
}

const setPath = (root: Record<string, unknown>, segments: string[], value: string): void => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let node: any = root
  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i]
    const isLast = i === segments.length - 1

    if (isLast) {
      if (segment === '') {
        node.push(value)
      } else if (/^\d+$/.test(segment) && Array.isArray(node)) {
        node[Number(segment)] = value
      } else {
        node[segment] = value
      }
      return
    }

    const key: number | string = /^\d+$/.test(segment) ? Number(segment) : segment
    const nextSegment = segments[i + 1]
    const nextIsArray = nextSegment === '' || /^\d+$/.test(nextSegment)
    if (node[key] === undefined) {
      node[key] = nextIsArray ? [] : {}
    }
    node = node[key]
  }
}

/** Decodes `where[...]=...` bracket-notation query params (or a single JSON `where=` param) into a Where clause. */
export const parseWhereFromSearchParams = (searchParams: URLSearchParams): undefined | WhereClause => {
  const root: Record<string, unknown> = {}
  let found = false

  for (const [key, value] of searchParams) {
    if (key === 'where') {
      try {
        return JSON.parse(value) as WhereClause
      } catch {
        continue
      }
    }

    const match = /^where((?:\[[^\]]*\])+)$/.exec(key)
    if (!match) {
      continue
    }
    found = true
    const segments = [...match[1].matchAll(/\[([^\]]*)\]/g)].map((m) => m[1])
    setPath(root, segments, value)
  }

  return found ? root : undefined
}
