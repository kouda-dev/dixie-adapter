'use client'

import { useEffect, useState } from 'react'

import {
  getConnectionStatus,
  installFetchConnectionMonitor,
  reportNetworkFailure,
  reportNetworkSuccess,
  subscribeConnectionStatus,
} from '../client/connectionStatus.js'

/**
 * Floating badge reflecting whether real network requests are actually succeeding —
 * no polling, no synthetic ping. A global fetch monitor (installed once, idempotent)
 * flips this on the outcome of whatever requests the admin panel (or anything else in
 * the page) genuinely makes; the browser's online/offline events feed into it too.
 */
export const ConnectionStatusWidget = () => {
  const [online, setOnline] = useState(() => getConnectionStatus())

  useEffect(() => {
    installFetchConnectionMonitor()
    const unsubscribe = subscribeConnectionStatus(setOnline)

    const handleOffline = () => reportNetworkFailure()
    const handleOnline = () => reportNetworkSuccess()
    window.addEventListener('offline', handleOffline)
    window.addEventListener('online', handleOnline)

    return () => {
      unsubscribe()
      window.removeEventListener('offline', handleOffline)
      window.removeEventListener('online', handleOnline)
    }
  }, [])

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
          background: online ? '#22c55e' : '#ef4444',
          borderRadius: '50%',
          display: 'inline-block',
          height: 8,
          width: 8,
        }}
      />
      {online ? 'Connected' : 'Offline'}
    </div>
  )
}
