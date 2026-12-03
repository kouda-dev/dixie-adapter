/**
 * Shared on/off state for "show the local Dexie cache instead of the server table,"
 * scoped per collection slug. Lets two independent slot components agree on one state
 * without a shared React ancestor: `LocalViewToggleButton` (registered as a
 * `listMenuItems` entry, in the filter bar's "..." menu) flips it; `LocalCacheListView`
 * (registered as `beforeListTable`, right above the real table) reads it to decide
 * whether to render its own table and hide the real one.
 */
type Listener = (active: boolean) => void

const state = new Map<string, boolean>()
const listeners = new Map<string, Set<Listener>>()

export const isLocalViewActive = (collectionSlug: string): boolean => state.get(collectionSlug) ?? false

export const setLocalViewActive = (collectionSlug: string, active: boolean): void => {
  if (state.get(collectionSlug) === active) {
    return
  }
  state.set(collectionSlug, active)
  for (const listener of listeners.get(collectionSlug) ?? []) {
    listener(active)
  }
}

export const subscribeLocalView = (collectionSlug: string, listener: Listener): (() => void) => {
  let set = listeners.get(collectionSlug)
  if (!set) {
    set = new Set()
    listeners.set(collectionSlug, set)
  }
  set.add(listener)
  return () => set?.delete(listener)
}
