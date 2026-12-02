import type { Payload } from 'payload'

import config from '@payload-config'
import { createPayloadRequest, getPayload } from 'payload'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { createPushHandler } from '../src/server/syncEndpoints.js'
import { devUser } from './helpers/credentials.js'

let payload: Payload
let authToken: string
let userId: string

beforeAll(async () => {
  payload = await getPayload({ config })
  const { token, user } = await payload.login({ collection: 'users', data: devUser })
  authToken = token ?? ''
  userId = user?.id ?? ''
})

afterAll(async () => {
  await payload.destroy()
})

describe('Plugin integration tests', () => {
  test('posts collection has sync metadata fields injected, synced defaults to true on the server', async () => {
    const post = await payload.create({
      collection: 'posts',
      data: {},
    })
    expect((post as unknown as { sync_version: number }).sync_version).toBe(1)
    // The server document is always its own authoritative state — `synced: false` is
    // only meaningful on an offline client's local copy, never on the server.
    expect((post as unknown as { synced: boolean }).synced).toBe(true)
  })

  test('ids are cuid2-generated and long (collision-resistant for many uncoordinated generators)', async () => {
    const post = await payload.create({ collection: 'posts', data: {} })
    expect(post.id).toMatch(/^[0-9a-z]+$/)
    expect(post.id.length).toBeGreaterThanOrEqual(32)
  })

  test('push endpoint creates a post, returns its sync_version, and sets synced true', async () => {
    const pushHandler = createPushHandler({ collections: { posts: true } })

    const request = new Request('http://localhost:3000/api/dexie-sync/push', {
      body: JSON.stringify({
        batchId: `test-batch-${Date.now()}`,
        items: [{ id: `local-${Date.now()}`, collection: 'posts', op: 'create' }],
      }),
      headers: { Authorization: `JWT ${authToken}` },
      method: 'POST',
    })

    const payloadRequest = await createPayloadRequest({ config, request })
    const response = await pushHandler(payloadRequest)
    const data = await response.json()

    expect(data.results[0]).toMatchObject({ status: 'synced', sync_version: 1 })
    const created = await payload.findByID({ id: data.results[0].id, collection: 'posts' })
    expect((created as unknown as { synced: boolean }).synced).toBe(true)
  })

  test('push endpoint reports a conflict when base_sync_version is stale', async () => {
    const pushHandler = createPushHandler({
      collections: { posts: { conflictResolution: 'manual' } },
    })

    const post = await payload.create({
      collection: 'posts',
      data: { author: userId, title: 'original' },
    })

    // Someone else updates the doc server-side, bumping its sync_version to 2.
    await payload.update({ id: post.id, collection: 'posts', data: { title: 'changed elsewhere' } })

    const request = new Request('http://localhost:3000/api/dexie-sync/push', {
      body: JSON.stringify({
        batchId: `test-batch-${Date.now()}`,
        items: [
          {
            id: post.id,
            base_sync_version: 1,
            collection: 'posts',
            data: { title: 'changed offline' },
            op: 'update',
          },
        ],
      }),
      headers: { Authorization: `JWT ${authToken}` },
      method: 'POST',
    })

    const payloadRequest = await createPayloadRequest({ config, request })
    const response = await pushHandler(payloadRequest)
    const data = await response.json()

    expect(data.results[0].status).toBe('conflict')
    expect(data.pull).toEqual([{ collection: 'posts', ids: [post.id] }])
  })

  test('an unresolved manual conflict reports "conflict" to the client but leaves the server doc synced: true', async () => {
    const pushHandler = createPushHandler({
      collections: { posts: { conflictResolution: 'manual' } },
    })

    const post = await payload.create({
      collection: 'posts',
      data: { author: userId, title: 'original' },
    })
    expect((post as unknown as { synced: boolean }).synced).toBe(true)

    // Someone else updates the doc server-side, bumping its sync_version to 2.
    await payload.update({ id: post.id, collection: 'posts', data: { title: 'changed elsewhere' } })

    const conflictingRequest = new Request('http://localhost:3000/api/dexie-sync/push', {
      body: JSON.stringify({
        batchId: `test-batch-${Date.now()}`,
        items: [
          {
            id: post.id,
            base_sync_version: 1,
            collection: 'posts',
            data: { title: 'changed offline' },
            op: 'update',
          },
        ],
      }),
      headers: { Authorization: `JWT ${authToken}` },
      method: 'POST',
    })

    const conflictPayloadRequest = await createPayloadRequest({ config, request: conflictingRequest })
    const conflictResponse = await pushHandler(conflictPayloadRequest)
    const conflictData = await conflictResponse.json()
    expect(conflictData.results[0].status).toBe('conflict')

    // The server document is untouched by the conflicting push, so it's still true.
    const afterConflict = await payload.findByID({ id: post.id, collection: 'posts' })
    expect((afterConflict as unknown as { synced: boolean }).synced).toBe(true)

    // The client resyncs against the now-current version — a successful push stays synced.
    const retryRequest = new Request('http://localhost:3000/api/dexie-sync/push', {
      body: JSON.stringify({
        batchId: `test-batch-${Date.now()}`,
        items: [
          {
            id: post.id,
            base_sync_version: (afterConflict as unknown as { sync_version: number }).sync_version,
            collection: 'posts',
            data: { title: 'resolved after resync' },
            op: 'update',
          },
        ],
      }),
      headers: { Authorization: `JWT ${authToken}` },
      method: 'POST',
    })

    const retryPayloadRequest = await createPayloadRequest({ config, request: retryRequest })
    const retryResponse = await pushHandler(retryPayloadRequest)
    const retryData = await retryResponse.json()
    expect(retryData.results[0].status).toBe('synced')

    const afterResolution = await payload.findByID({ id: post.id, collection: 'posts' })
    expect((afterResolution as unknown as { synced: boolean }).synced).toBe(true)
  })

  test('field-level conflictResolution override wins over the entity-level strategy', async () => {
    const pushHandler = createPushHandler({
      collections: {
        posts: {
          conflictResolution: 'manual',
          fields: { title: { conflictResolution: 'server-wins' } },
        },
      },
    })

    const post = await payload.create({
      collection: 'posts',
      data: { author: userId, title: 'original' },
    })
    await payload.update({ id: post.id, collection: 'posts', data: { title: 'changed elsewhere' } })

    const request = new Request('http://localhost:3000/api/dexie-sync/push', {
      body: JSON.stringify({
        batchId: `test-batch-${Date.now()}`,
        items: [
          {
            id: post.id,
            base_sync_version: 1,
            collection: 'posts',
            data: { title: 'changed offline' },
            op: 'update',
          },
        ],
      }),
      headers: { Authorization: `JWT ${authToken}` },
      method: 'POST',
    })

    const payloadRequest = await createPayloadRequest({ config, request })
    const response = await pushHandler(payloadRequest)
    const data = await response.json()

    // title has a field-level server-wins override, so it resolves cleanly instead of conflicting.
    expect(data.results[0].status).toBe('synced')
    const updated = await payload.findByID({ id: post.id, collection: 'posts' })
    expect(updated.title).toBe('changed elsewhere')
  })

  test('push endpoint soft-deletes instead of removing the document', async () => {
    const pushHandler = createPushHandler({ collections: { posts: true } })
    const post = await payload.create({
      collection: 'posts',
      data: { author: userId, title: 'to delete' },
    })

    const request = new Request('http://localhost:3000/api/dexie-sync/push', {
      body: JSON.stringify({
        batchId: `test-batch-${Date.now()}`,
        items: [{ id: post.id, base_sync_version: 1, collection: 'posts', op: 'delete' }],
      }),
      headers: { Authorization: `JWT ${authToken}` },
      method: 'POST',
    })

    const payloadRequest = await createPayloadRequest({ config, request })
    const response = await pushHandler(payloadRequest)
    const data = await response.json()
    expect(data.results[0].status).toBe('synced')

    const stillExists = await payload.findByID({ id: post.id, collection: 'posts', trash: true })
    expect((stillExists as unknown as { deletedAt: string }).deletedAt).toBeTruthy()
  })

  test('admin/API hard delete is not blocked by the plugin', async () => {
    const post = await payload.create({
      collection: 'posts',
      data: { author: userId, title: 'hard delete me' },
    })

    await payload.delete({ id: post.id, collection: 'posts' })

    await expect(payload.findByID({ id: post.id, collection: 'posts' })).rejects.toThrow()
  })

  test('the admin panel\'s native "move to trash" path (an update setting deletedAt) soft-deletes', async () => {
    const post = await payload.create({
      collection: 'posts',
      data: { author: userId, title: 'trash me from the admin panel' },
    })

    // This is exactly what Payload's admin UI does under the hood for a trash-enabled
    // collection's Delete action: an update setting `deletedAt`, not a delete call.
    await payload.update({
      id: post.id,
      collection: 'posts',
      data: { deletedAt: new Date().toISOString() },
    })

    await expect(payload.findByID({ id: post.id, collection: 'posts' })).rejects.toThrow()

    const trashed = await payload.findByID({ id: post.id, collection: 'posts', trash: true })
    expect((trashed as unknown as { deletedAt: string }).deletedAt).toBeTruthy()
  })
})
