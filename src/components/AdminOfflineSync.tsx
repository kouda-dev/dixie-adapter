import { AdminOfflineSyncClient } from './AdminOfflineSyncClient.js'

/**
 * Registered into `config.admin.components.header` only when `adminOffline: true`.
 * Relies on the admin-wide `<DexieProvider>` plugin.ts registers via
 * `admin.components.providers` (not its own nested one — one Dexie DB/sync-engine
 * instance per admin page, shared with LocalFirstDocumentSync and LocalCacheListView).
 */
export const AdminOfflineSync = () => <AdminOfflineSyncClient />
