'use client'

import { useEffect, useState } from 'react'

import {
  getConnectionStatus,
  installFetchConnectionMonitor,
  reportNetworkFailure,
  reportNetworkSuccess,
  subscribeConnectionStatus,
} from '../client/connectionStatus.js'
import { getSyncActivity, subscribeSyncActivity } from '../client/syncActivity.js'

/**
 * Floating badge reflecting whether real network requests are actually succeeding —
 * no polling, no synthetic ping. A global fetch monitor (installed once, idempotent)
 * flips this on the outcome of whatever requests the admin panel (or anything else in
 * the page) genuinely makes; the browser's online/offline events feed into it too.
 * While a push or pull round-trip is in flight, this shows "Syncing…" instead,
 * regardless of the underlying online/offline state (a sync can only be in flight
 * while online, but the label takes priority since it's the more specific state).
 */
export const ConnectionStatusWidget = () => {
  const [online, setOnline] = useState(() => getConnectionStatus())
  const [syncing, setSyncing] = useState(() => getSyncActivity())

  useEffect(() => {
    installFetchConnectionMonitor()
    const unsubscribeConnection = subscribeConnectionStatus(setOnline)
    const unsubscribeSync = subscribeSyncActivity(setSyncing)

    const handleOffline = () => reportNetworkFailure()
    const handleOnline = () => reportNetworkSuccess()
    window.addEventListener('offline', handleOffline)
    window.addEventListener('online', handleOnline)

    return () => {
      unsubscribeConnection()
      unsubscribeSync()
      window.removeEventListener('offline', handleOffline)
      window.removeEventListener('online', handleOnline)
    }
  }, [])

  const label = syncing ? 'Syncing…' : online ? 'Connected' : 'Offline'
  const dotColor = syncing ? '#3b82f6' : online ? '#22c55e' : '#ef4444'

  return (
    <div
      style={{
        alignItems: 'center',
        background: 'var(--theme-elevation-0, #fff)',
        border: '1px solid var(--theme-elevation-150, #e5e5e5)',
        borderRadius: 999,
        bottom: 16,
        boxShadow: '0 2px 8px rgba(0,0,0,0.12)',
        display: 'flex',
        fontSize: 12,
        gap: 8,
        padding: '6px 12px',
        position: 'fixed',
        right: 16,
        zIndex: 1000,
      }}
    >
      <span
        style={{
          animation: syncing ? 'dexie-sync-pulse 1s ease-in-out infinite' : undefined,
          background: dotColor,
          borderRadius: '50%',
          display: 'inline-block',
          height: 8,
          width: 8,
        }}
      />
      {label}
      {syncing && (
        <style>{`@keyframes dexie-sync-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.3; } }`}</style>
      )}
    </div>
  )
}
