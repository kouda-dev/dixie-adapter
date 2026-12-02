import type { ConflictResolutionStrategy } from '../types.js'

export type ConflictResolutionResult = {
  /** Fields that still disagree and require manual resolution (strategy === 'manual'). */
  conflictFields: string[]
  /** The data to persist. Undefined when the whole batch item must wait for manual resolution. */
  resolvedData?: Record<string, unknown>
}

const resolveField = (
  strategy: ConflictResolutionStrategy,
  currentValue: unknown,
  incomingValue: unknown,
  currentUpdatedAt: string,
  incomingUpdatedAt: string | undefined,
): { conflict: boolean; value: unknown } => {
  switch (strategy) {
    case 'client-wins':
      return { conflict: false, value: incomingValue }
    case 'last-write-wins':
      if (!incomingUpdatedAt || new Date(currentUpdatedAt) > new Date(incomingUpdatedAt)) {
        return { conflict: false, value: currentValue }
      }
      return { conflict: false, value: incomingValue }
    case 'manual':
      return { conflict: currentValue !== incomingValue, value: currentValue }
    case 'server-wins':
    default:
      return { conflict: false, value: currentValue }
  }
}

/**
 * Called whenever a client's base_sync_version doesn't match the server's current
 * sync_version — i.e. someone else changed the record since the client last saw it.
 * `getFieldStrategy` resolves the effective strategy per field (defaults -> collection -> field).
 */
export const resolveConflict = (
  getFieldStrategy: (field: string) => ConflictResolutionStrategy,
  currentDoc: Record<string, unknown>,
  incomingData: Record<string, unknown>,
  incomingUpdatedAt: string | undefined,
): ConflictResolutionResult => {
  const currentUpdatedAt = (currentDoc.updatedAt as string) ?? new Date().toISOString()
  const resolvedData: Record<string, unknown> = {}
  const conflictFields: string[] = []
  let blockedByManualConflict = false

  for (const field of Object.keys(incomingData)) {
    const strategy = getFieldStrategy(field)
    const { conflict, value } = resolveField(
      strategy,
      currentDoc[field],
      incomingData[field],
      currentUpdatedAt,
      incomingUpdatedAt,
    )
    if (conflict) {
      conflictFields.push(field)
      if (strategy === 'manual') {
        blockedByManualConflict = true
      }
    } else {
      resolvedData[field] = value
    }
  }

  if (blockedByManualConflict) {
    return { conflictFields, resolvedData: undefined }
  }

  return { conflictFields, resolvedData }
}
