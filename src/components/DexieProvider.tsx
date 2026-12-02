import type { SanitizedConfig } from 'payload'
import type { ReactNode } from 'react'

import type { DexieAdapterConfig } from '../types.js'

import { getEntityConfig } from '../config.js'
import { getIndexedFieldNames } from '../fields.js'
import { DexieClientProvider } from './DexieClientProvider.js'

export type DexieProviderProps = {
  children: ReactNode
  /**
   * The Payload config your app already resolves (e.g. the default export of
   * `payload.config.ts`, or `payload.config` off an already-resolved `Payload`
   * instance). A library can't import your app's `@payload-config` alias itself, so
   * this is the one thing you still pass in — everything else (which collections/
   * globals are offline-first, their indexed field names, the plugin's own options)
   * is read straight off it.
   */
  config: Promise<SanitizedConfig> | SanitizedConfig
  /** Override fetch (e.g. for testing); defaults to the global fetch. */
  fetchImpl?: typeof fetch
  /** Endpoint used to resolve the current user. Defaults to '/api/users/me'. */
  meEndpoint?: string
}

/**
 * Server component: resolves the Payload config, pulls out the `dexieAdapter` plugin
 * options it stashed on `config.custom.dexieAdapter`, and the indexed field *names* of
 * every collection/global the plugin enabled — then hands all of it to the client
 * provider that actually creates the Context. (Context requires a Client Component, so
 * this nests one rather than being one itself.) Only plain strings cross that
 * server/client boundary — full `Field` objects can carry functions (e.g. `label`,
 * `validate`) that Next.js can't serialize into a Client Component prop.
 */
export const DexieProvider = async ({ children, config, fetchImpl, meEndpoint }: DexieProviderProps) => {
  const resolvedConfig = await config
  const pluginOptions = (resolvedConfig.custom?.dexieAdapter as DexieAdapterConfig | undefined) ?? {}

  const indexedFieldsBySlug: Record<string, string[]> = {}
  for (const collection of resolvedConfig.collections ?? []) {
    if (getEntityConfig(pluginOptions, 'collections', collection.slug)) {
      indexedFieldsBySlug[collection.slug] = getIndexedFieldNames(collection.fields)
    }
  }
  for (const global of resolvedConfig.globals ?? []) {
    if (getEntityConfig(pluginOptions, 'globals', global.slug)) {
      indexedFieldsBySlug[global.slug] = getIndexedFieldNames(global.fields)
    }
  }

  return (
    <DexieClientProvider
      fetchImpl={fetchImpl}
      indexedFieldsBySlug={indexedFieldsBySlug}
      meEndpoint={meEndpoint}
      pluginOptions={pluginOptions}
    >
      {children}
    </DexieClientProvider>
  )
}
