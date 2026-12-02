'use client'

import { useOffline } from 'next/offline'

/**
 * Suspense fallback for this route segment — gives Next's `experimental.useOffline`
 * (see dev/next.config.mjs) a boundary to retry into instead of throwing a
 * NetworkError and falling back to a hard browser reload when a navigation (e.g.
 * the redirect after a delete, or a list-view pagination/filter change) happens
 * while offline.
 */
export default function AdminLoading() {
  const isOffline = useOffline()

  return (
    <div style={{ color: 'var(--theme-elevation-500, #666)', padding: '2rem', textAlign: 'center' }}>
      {isOffline ? 'Waiting for connection…' : 'Loading…'}
    </div>
  )
}
