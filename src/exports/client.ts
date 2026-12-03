export type { AdminOfflineApi } from '../client/adminOfflineSync.js'
export { installAdminOfflineInterceptor } from '../client/adminOfflineSync.js'
export { localCreate, localDelete, localFind, localFindByID, localUpdate } from '../client/api.js'
export type { LocalApiContext } from '../client/api.js'
export { resolveCurrentUser } from '../client/auth.js'
export {
  getConnectionStatus,
  installFetchConnectionMonitor,
  reportNetworkFailure,
  reportNetworkSuccess,
  subscribeConnectionStatus,
} from '../client/connectionStatus.js'
export { createDexieDatabase } from '../client/db.js'
export type { DexieDatabase, MediaCacheEntry, MetaEntry, OutboxEntry, SyncedRecord } from '../client/db.js'
export { runGc } from '../client/gc.js'
export { cacheRecordMedia, getCachedMediaBlob, getCachedSelfMediaBlob } from '../client/media.js'
export {
  cacheCurrentUser,
  clearCachedCurrentUser,
  getCachedCurrentUser,
  getPullCursor,
  setPullCursor,
} from '../client/meta.js'
export type { CachedUser } from '../client/meta.js'
export { buildDexieSchema } from '../client/schema.js'
export type { DexieStoreSchema } from '../client/schema.js'
export { beginSyncActivity, endSyncActivity, getSyncActivity, subscribeSyncActivity } from '../client/syncActivity.js'
export { createSyncEngine, SyncEngine } from '../client/syncEngine.js'
export type { SyncEngineOptions } from '../client/syncEngine.js'
export { TabCoordinator } from '../client/tabCoordinator.js'
export { extractIdsFromWhere, matchesWhere, parseWhereFromSearchParams } from '../client/where.js'
export type { WhereClause } from '../client/where.js'
export { AdminOfflineSyncClient } from '../components/AdminOfflineSyncClient.js'
export { ConnectionStatusWidget } from '../components/ConnectionStatusWidget.js'
export { DexieClientProvider, useDexie, useDexieLiveQuery } from '../components/DexieClientProvider.js'
export type { DexieClientProviderProps, DexieContextValue } from '../components/DexieClientProvider.js'
export { LocalCacheListView } from '../components/LocalCacheListView.js'
export type { LocalCacheListViewProps } from '../components/LocalCacheListView.js'
export { LocalFirstDocumentSync } from '../components/LocalFirstDocumentSync.js'
export { LocalViewToggleButton } from '../components/LocalViewToggleButton.js'
export type { LocalViewToggleButtonProps } from '../components/LocalViewToggleButton.js'
export { getIndexedFieldNames } from '../fields.js'
export { createRecordId } from '../id.js'
