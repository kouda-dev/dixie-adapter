import type {
  ConflictResolutionStrategy,
  DexieAdapterConfig,
  GCConfig,
  MediaFieldConfig,
  SyncEntityConfig,
} from './types.js'

type EntityMap = Record<string, boolean | SyncEntityConfig | undefined>

export const getEntityConfig = (
  pluginOptions: DexieAdapterConfig,
  kind: 'collections' | 'globals',
  slug: string,
): boolean | SyncEntityConfig | undefined => (pluginOptions[kind] as EntityMap | undefined)?.[slug]

export const normalizeEntityConfig = (
  entityConfig: boolean | SyncEntityConfig | undefined,
): SyncEntityConfig => {
  if (!entityConfig || entityConfig === true) {
    return {}
  }
  return entityConfig
}

/** The field name holding ownership, regardless of whether a custom filter/stamp was supplied. */
export const getOwnershipFieldName = (
  entityConfig: boolean | SyncEntityConfig | undefined,
): string | undefined => {
  const entity = normalizeEntityConfig(entityConfig)
  if (!entity.ownership) {
    return undefined
  }
  if (entity.ownership === true) {
    return 'owner'
  }
  return entity.ownership.field ?? 'owner'
}

const mergeShallow = <T extends Record<string, unknown>>(
  ...layers: (T | undefined)[]
): T | undefined => {
  const present = layers.filter((layer): layer is T => Boolean(layer))
  if (present.length === 0) {
    return undefined
  }
  return Object.assign({}, ...present) as T
}

/** Resolves conflictResolution/gc/media for one field, cascading defaults -> entity -> field. */
export const resolveConflictStrategy = (
  pluginOptions: DexieAdapterConfig,
  entity: SyncEntityConfig,
  field?: string,
): ConflictResolutionStrategy => {
  const fieldConfig = field ? entity.fields?.[field] : undefined
  return (
    fieldConfig?.conflictResolution ??
    entity.conflictResolution ??
    pluginOptions.defaults?.conflictResolution ??
    'server-wins'
  )
}

export const resolveGcConfig = (
  pluginOptions: DexieAdapterConfig,
  entity: SyncEntityConfig,
  field?: string,
): GCConfig =>
  mergeShallow(
    pluginOptions.defaults?.gc,
    entity.gc,
    field ? entity.fields?.[field]?.gc : undefined,
  ) ?? {}

export const resolveMediaConfig = (
  pluginOptions: DexieAdapterConfig,
  entity: SyncEntityConfig,
  field?: string,
): MediaFieldConfig =>
  mergeShallow(
    pluginOptions.defaults?.media,
    entity.media,
    field ? entity.fields?.[field]?.media : undefined,
  ) ?? {}
