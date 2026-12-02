'use client'

import { useEffect } from 'react'

import { installAdminOfflineInterceptor } from '../client/adminOfflineSync.js'
import { useDexie } from './DexieClientProvider.js'

/**
 * Renders nothing — just installs the admin-wide local-first fetch interceptor once
 * the Dexie context (db, sync engine, bound local API) is ready. See
 * client/adminOfflineSync.ts for what it actually does.
 */
export const AdminOfflineSyncClient = () => {
  const { engine, localCreate, localDelete, localFind, localFindByID, localUpdate, pluginOptions } = useDexie()

  useEffect(() => {
    installAdminOfflineInterceptor(pluginOptions, {
      localCreate,
      localDelete,
      localFind,
      localFindByID,
      localUpdate,
      pull: (collection, ids) => engine.pull(collection, ids),
      syncOnce: () => engine.syncOnce(),
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return null
}
