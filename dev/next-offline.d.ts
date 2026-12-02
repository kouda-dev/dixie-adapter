// Next's package.json has no "exports" entry for this subpath, so `moduleResolution:
// nodenext` can't resolve it even though `next/offline` exists and works at runtime
// (and under classic/bundler resolution). See the "offline support" guide this backs:
// node_modules/next/dist/docs/01-app/02-guides/offline-support.md
declare module 'next/offline' {
  export function useOffline(): boolean
}
