'use client'

import { Button, Pill, useListQuery } from '@payloadcms/ui'
import { usePathname } from 'next/navigation.js'
import { Fragment, useEffect, useMemo, useState } from 'react'

import { isLocalViewActive, subscribeLocalView } from '../client/localViewToggle.js'
import { matchesWhere } from '../client/where.js'
import { useDexie, useDexieLiveQuery } from './DexieClientProvider.js'

const formatValue = (value: unknown): string => {
  if (value === null || value === undefined) {
    return '—'
  }
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value)
  }
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

/** Approximates Payload's search box: a case-insensitive substring match across top-level string fields. */
const matchesSearch = (doc: Record<string, unknown>, search: string): boolean => {
  const needle = search.toLowerCase()
  return Object.values(doc).some((value) => typeof value === 'string' && value.toLowerCase().includes(needle))
}

const sortDocs = <T extends Record<string, unknown>>(docs: T[], sort: string | string[] | undefined): T[] => {
  const key = Array.isArray(sort) ? sort[0] : sort
  if (!key) {
    return docs
  }
  const desc = key.startsWith('-')
  const field = desc ? key.slice(1) : key
  return [...docs].sort((a, b) => {
    const av = a[field]
    const bv = b[field]
    if (av === bv) {
      return 0
    }
    const result = (av as string | number) > (bv as string | number) ? 1 : -1
    return desc ? -result : result
  })
}

export type LocalCacheListViewProps = {
  collectionSlug: string
}

/**
 * Registered as `admin.components.beforeListTable` (see plugin.ts) — sits directly
 * above the real table, below the filter bar. Renders nothing unless
 * `LocalViewToggleButton` (the "Show local cache" item in the filter bar's "..." menu)
 * has switched this collection into local mode, at which point it takes over the
 * table's spot: a collapsible table sourced straight from the local Dexie cache (no
 * server round-trip of any kind, works the same online or offline), and hides
 * Payload's real `.collection-list__tables` sibling via scoped CSS so only one table
 * shows at a time. Pagination/sort controls stay the real ones — `PageControls`
 * renders outside the hidden element, and both tables read the same `useListQuery()`
 * page/limit/sort/where/search state, so they already move together. Column selection
 * isn't reproduced — the expanded row always shows every cached field.
 */
export const LocalCacheListView = ({ collectionSlug }: LocalCacheListViewProps) => {
  const { engine } = useDexie()
  const { query } = useListQuery()
  const pathname = usePathname() ?? ''
  const [active, setActive] = useState(() => isLocalViewActive(collectionSlug))
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [pulling, setPulling] = useState(false)

  useEffect(() => subscribeLocalView(collectionSlug, setActive), [collectionSlug])

  const isTrashView = pathname.endsWith('/trash')
  const listBasePath = isTrashView ? pathname.slice(0, -'/trash'.length) : pathname

  const allDocs = useDexieLiveQuery(
    async (db) => {
      const table = db[collectionSlug]
      if (!table) {
        return []
      }
      return table.toCollection().toArray()
    },
    [collectionSlug],
  )

  const page = query.page ?? 1
  const limit = query.limit ?? 10

  const filtered = useMemo(() => {
    if (!allDocs) {
      return undefined
    }
    let docs = allDocs.filter((doc) => (isTrashView ? Boolean(doc.deletedAt) : !doc.deletedAt))
    docs = docs.filter((doc) => matchesWhere(doc, query.where))
    if (query.search) {
      docs = docs.filter((doc) => matchesSearch(doc, query.search as string))
    }
    return sortDocs(docs, query.sort)
  }, [allDocs, isTrashView, query.where, query.search, query.sort])

  const totalPages = filtered ? Math.max(1, Math.ceil(filtered.length / limit)) : 1
  const pageDocs = filtered?.slice((page - 1) * limit, page * limit)

  if (!active) {
    return null
  }

  const toggleRow = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }

  const handlePull = async () => {
    setPulling(true)
    try {
      await engine.pull(collectionSlug)
    } finally {
      setPulling(false)
    }
  }

  return (
    <div>
      {/* Only one table at a time: hides the real server-fetched table (a sibling,
          not something this slot can otherwise suppress) while local mode is active. */}
      <style>{'.collection-list__tables { display: none; }'}</style>

      <div style={{ alignItems: 'center', display: 'flex', gap: 'calc(var(--base) / 2)', marginBottom: 'calc(var(--base) / 2)' }}>
        <Pill pillStyle="light" size="small">
          Local cache{filtered ? ` — ${filtered.length} record${filtered.length === 1 ? '' : 's'}` : ''}
        </Pill>
        <Button buttonStyle="secondary" disabled={pulling} onClick={() => void handlePull()} size="small">
          {pulling ? 'Pulling…' : 'Pull latest'}
        </Button>
      </div>

      <div className="table">
        <table cellPadding="0" cellSpacing="0">
          <tbody>
            {pageDocs && pageDocs.length === 0 && (
              <tr className="row-1">
                <td>No local records cached {isTrashView ? 'in the trash' : 'for this collection'} yet.</td>
              </tr>
            )}
            {pageDocs?.map((doc, index) => {
              const id = String(doc.id)
              const isOpen = expanded.has(id)
              const title = String(doc.title ?? doc.name ?? id)
              const href = `${listBasePath}${isTrashView ? '/trash' : ''}/${id}`

              return (
                <Fragment key={id}>
                  <tr className={`row-${index + 1}`} data-id={id}>
                    <td>
                      <Button buttonStyle="none" onClick={() => toggleRow(id)} size="small">
                        {isOpen ? '▼' : '▶'} {title}
                      </Button>
                    </td>
                    <td>
                      {Boolean(doc.deletedAt) && <Pill pillStyle="error" size="small">trashed</Pill>}
                      {!doc.synced && <Pill pillStyle="warning" size="small">pending sync</Pill>}
                    </td>
                    <td>
                      <Button buttonStyle="pill" el="link" size="small" to={href}>
                        Open
                      </Button>
                    </td>
                  </tr>
                  {isOpen && (
                    <tr className={`row-${index + 1}-detail`} data-id={id}>
                      <td colSpan={3}>
                        <table cellPadding="0" cellSpacing="0">
                          <tbody>
                            {Object.keys(doc)
                              .sort()
                              .map((key) => (
                                <tr key={key}>
                                  <td style={{ whiteSpace: 'nowrap' }}>{key}</td>
                                  <td style={{ overflowWrap: 'anywhere' }}>
                                    {formatValue((doc as Record<string, unknown>)[key])}
                                  </td>
                                </tr>
                              ))}
                          </tbody>
                        </table>
                      </td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>

      {filtered && filtered.length > 0 && (
        <div style={{ color: 'var(--theme-elevation-500)', fontSize: 'var(--base-body-size)', marginTop: 'calc(var(--base) / 4)' }}>
          Page {page} of {totalPages} ({filtered.length} matching local record{filtered.length === 1 ? '' : 's'})
        </div>
      )}
    </div>
  )
}
