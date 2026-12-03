'use client'

import { useDexie, useDexieLiveQuery } from 'payload-plugin-dexie-adapter/client'
import { useState } from 'react'

import { devUser } from '../../helpers/credentials.js'

export const DexieDemo = () => {
  const { engine, localCreate, ready, user } = useDexie()
  const [title, setTitle] = useState('')
  const [status, setStatus] = useState('Ready.')

  // Live-updates automatically whenever the underlying Dexie table changes —
  // no manual refetch after create/sync.
  const posts = useDexieLiveQuery((db) => db.posts?.toArray() ?? [], [])

  const login = async () => {
    setStatus('Logging in...')
    const res = await fetch('/api/users/login', {
      body: JSON.stringify(devUser),
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      method: 'POST',
    })
    setStatus(res.ok ? 'Logged in — reload to pick up the session.' : 'Login failed.')
    if (res.ok) {
      window.location.reload()
    }
  }

  const createOfflinePost = async () => {
    if (!title.trim()) {
      return
    }
    await localCreate('posts', { title })
    setTitle('')
    setStatus('Post saved locally (pending sync).')
  }

  const syncNow = async () => {
    setStatus('Syncing...')
    const response = await engine.syncOnce()
    if (!response) {
      setStatus('Nothing to sync.')
      return
    }
    const conflicts = response.results.filter((r) => r.status === 'conflict').length
    const errors = response.results.filter((r) => r.status === 'error').length
    setStatus(
      `Synced ${response.results.length} item(s)` +
        (conflicts ? ` — ${conflicts} conflict(s)` : '') +
        (errors ? ` — ${errors} error(s)` : ''),
    )
  }

  return (
    <div style={{ margin: '0 auto', maxWidth: 640, padding: 24 }}>
      <h1>Dexie Adapter Demo</h1>
      <p style={{ color: '#555' }}>
        Tab role: <strong>{engine.isLeader() ? 'leader (runs polling/GC)' : 'follower'}</strong>.
        Open this page in a second tab to see the other one become the follower.
      </p>

      {!ready ? (
        <p>Resolving session...</p>
      ) : !user ? (
        <button onClick={() => void login()} type="button">
          Log in as {devUser.email}
        </button>
      ) : (
        <p>
          Logged in as <strong>{user.email}</strong> (cached offline-capable).
        </p>
      )}

      <p style={{ background: '#eee', borderRadius: 4, padding: '8px 12px' }}>{status}</p>

      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        <input
          onChange={(e) => setTitle(e.target.value)}
          placeholder="New post title"
          style={{ flex: 1, padding: 8 }}
          value={title}
        />
        <button disabled={!user} onClick={() => void createOfflinePost()} type="button">
          Create offline
        </button>
        <button onClick={() => void syncNow()} type="button">
          Sync now
        </button>
      </div>

      <ul style={{ listStyle: 'none', padding: 0 }}>
        {(posts ?? [])
          .slice()
          .sort((a, b) => ((a.updatedAt as string) < (b.updatedAt as string) ? 1 : -1))
          .map((post) => (
            <li
              key={post.id}
              style={{
                border: '1px solid #ddd',
                borderRadius: 4,
                display: 'flex',
                justifyContent: 'space-between',
                marginBottom: 8,
                padding: 8,
              }}
            >
              <span>{(post.title as string) || '(untitled)'}</span>
              <span
                style={{
                  color:
                    post.sync_status === 'synced'
                      ? 'green'
                      : post.sync_status === 'conflict'
                        ? 'orange'
                        : post.sync_status === 'error'
                          ? 'red'
                          : '#888',
                }}
              >
                {post.sync_status ?? 'pending'}
              </span>
            </li>
          ))}
      </ul>

      <p style={{ color: '#888', fontSize: 13 }}>
        To test true offline behavior: open DevTools → Network → set &quot;Offline&quot;, create a
        post, then go back online and click &quot;Sync now&quot;.
      </p>
    </div>
  )
}
