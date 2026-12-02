import type { Field, SanitizedConfig } from 'payload'
import type { ReactNode } from 'react'

import type { DexieAdapterConfig } from '../types.js'

import { getEntityConfig } from '../config.js'
import { DexieClientProvider } from './DexieClientProvider.js'

export type DexieProviderProps = {
  children: ReactNode
  /**
   * The Payload config your app already resolves (e.g. the default export of
   * `payload.config.ts`, or `payload.config` off an already-resolved `Payload`
   * instance). A library can't import your app's `@payload-config` alias itself, so
   * this is the one thing you still pass in — everything else (which collections/
   * globals are offline-first, their field arrays for indexing, the plugin's own
   * options) is read straight off it.
   */
  config: Promise<SanitizedConfig> | SanitizedConfig
  /** Override fetch (e.g. for testing); defaults to the global fetch. */
  fetchImpl?: typeof fetch
  /** Endpoint used to resolve the current user. Defaults to '/api/users/me'. */
  meEndpoint?: string
}

/**
 * Server component: resolves the Payload config, pulls out the `dexieAdapter` plugin
 * options it stashed on `config.custom.dexieAdapter`, and the field arrays of every
 * collection/global the plugin enabled — then hands all of it to the client provider
 * that actually creates the Context. (Context requires a Client Component, so this
 * nests one rather than being one itself.)
 */
export const DexieProvider = async ({ children, config, fetchImpl, meEndpoint }: DexieProviderProps) => {
  const resolvedConfig = await config
  const pluginOptions = (resolvedConfig.custom?.dexieAdapter as DexieAdapterConfig | undefined) ?? {}

  const fieldsBySlug: Record<string, Field[]> = {}
  for (const collection of resolvedConfig.collections ?? []) {
    if (getEntityConfig(pluginOptions, 'collections', collection.slug)) {
      fieldsBySlug[collection.slug] = collection.fields
    }
  }
  for (const global of resolvedConfig.globals ?? []) {
    if (getEntityConfig(pluginOptions, 'globals', global.slug)) {
      fieldsBySlug[global.slug] = global.fields
    }
  }

  return (
    <DexieClientProvider
      fetchImpl={fetchImpl}
      fieldsBySlug={fieldsBySlug}
      meEndpoint={meEndpoint}
      pluginOptions={pluginOptions}
    >
      {children}
    </DexieClientProvider>
  )
}
