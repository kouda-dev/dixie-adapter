'use client'

import { useEffect } from 'react'

import { installAdminOfflineInterceptor } from '../client/adminOfflineSync.js'
import { useDexie } from './DexieClientProvider.js'

/**
 * Renders nothing — just installs the admin-wide offline fetch fallback once the
 * Dexie context (db, sync engine, bound local API) is ready. See
 * client/adminOfflineSync.ts for what it actually does.
 */
export const AdminOfflineSyncClient = () => {
  const { localCreate, localDelete, localFind, localFindByID, localUpdate, pluginOptions } = useDexie()

  useEffect(() => {
    installAdminOfflineInterceptor(pluginOptions, {
      localCreate,
      localDelete,
      localFind,
      localFindByID,
      localUpdate,
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return null
}
