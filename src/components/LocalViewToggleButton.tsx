'use client'

import { PopupList } from '@payloadcms/ui'
import { useEffect, useState } from 'react'

import { isLocalViewActive, setLocalViewActive, subscribeLocalView } from '../client/localViewToggle.js'

export type LocalViewToggleButtonProps = {
  collectionSlug: string
}

/**
 * Registered as a `listMenuItems` entry (see plugin.ts) — Payload's only supported
 * slot inside the list's own filter-bar "..." menu. Flips the shared toggle that
 * `LocalCacheListView` (registered as `beforeListTable`) reads to decide whether to
 * show the local Dexie cache instead of the real server-fetched table.
 */
export const LocalViewToggleButton = ({ collectionSlug }: LocalViewToggleButtonProps) => {
  const [active, setActive] = useState(() => isLocalViewActive(collectionSlug))

  useEffect(() => subscribeLocalView(collectionSlug, setActive), [collectionSlug])

  return (
    <PopupList.Button active={active} onClick={() => setLocalViewActive(collectionSlug, !active)}>
      {active ? 'Showing local cache' : 'Show local cache'}
    </PopupList.Button>
  )
}
