type Listener = (active: boolean) => void

const listeners = new Set<Listener>()

/** Ref-counted: a pull and a push can overlap (e.g. pullAfterPush), so only the last one ending flips this off. */
let activeCount = 0

const notify = (): void => {
  const active = activeCount > 0
  for (const listener of listeners) {
    listener(active)
  }
}

/** Call right before a push or pull round-trip starts. */
export const beginSyncActivity = (): void => {
  activeCount += 1
  if (activeCount === 1) {
    notify()
  }
}

/** Call once that same push or pull round-trip settles (success or failure). */
export const endSyncActivity = (): void => {
  activeCount = Math.max(0, activeCount - 1)
  if (activeCount === 0) {
    notify()
  }
}

export const getSyncActivity = (): boolean => activeCount > 0

export const subscribeSyncActivity = (listener: Listener): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
