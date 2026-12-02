import { withPayload } from '@payloadcms/next/withPayload'
import { fileURLToPath } from 'url'
import path from 'path'

const dirname = path.dirname(fileURLToPath(import.meta.url))

/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    // Without this, a failed admin-panel navigation (e.g. the redirect after a
    // delete, or a list-view pagination/filter change) throws a NetworkError when
    // offline and Next falls back to a hard browser reload — which also fails,
    // since the page itself needs the network too. With it, Next keeps the
    // navigation pending and retries automatically once connectivity returns,
    // instead of erroring or reloading. See admin/[[...segments]]/loading.tsx for
    // the Suspense boundary this relies on. Most reliable in a production build
    // (`next build && next start`); dev mode is not a faithful reference for it.
    useOffline: true,
  },
  webpack: (webpackConfig) => {
    webpackConfig.resolve.extensionAlias = {
      '.cjs': ['.cts', '.cjs'],
      '.js': ['.ts', '.tsx', '.js', '.jsx'],
      '.mjs': ['.mts', '.mjs'],
    }

    return webpackConfig
  },
}

export default withPayload(nextConfig, { devBundleServerPackages: false })
