import { createId } from '@paralleldrive/cuid2'

type HeartbeatMessage = { id: string; leaving?: boolean }

const HEARTBEAT_INTERVAL_MS = 2_000
const PEER_TIMEOUT_MS = 5_000

/**
 * Elects a single "leader" tab across all open tabs sharing one Dexie database, so
 * only one of them runs the sync engine's polling/websocket loop — the others stay
 * passive and simply read whatever the leader writes into the shared IndexedDB.
 * Degrades to "always leader" when BroadcastChannel isn't available (SSR, old browsers).
 */
export class TabCoordinator {
  private channel?: BroadcastChannel
  private destroyed = false
  private heartbeatHandle?: ReturnType<typeof setInterval>
  private readonly id = createId()
  private leader = true
  private readonly peers = new Map<string, number>()

  constructor(channelName = 'dexie-sync-coordinator') {
    if (typeof BroadcastChannel === 'undefined') {
      return
    }

    this.channel = new BroadcastChannel(channelName)
    this.channel.onmessage = (event: MessageEvent<HeartbeatMessage>) => {
      if (event.data.leaving) {
        this.peers.delete(event.data.id)
      } else {
        this.peers.set(event.data.id, Date.now())
      }
      this.recomputeLeader()
    }

    this.heartbeatHandle = setInterval(() => this.broadcast(), HEARTBEAT_INTERVAL_MS)
    this.broadcast()

    if (typeof window !== 'undefined') {
      window.addEventListener('beforeunload', () => this.broadcast(true))
    }
  }

  private broadcast(leaving = false): void {
    if (this.destroyed) {
      return
    }
    this.channel?.postMessage({ id: this.id, leaving } satisfies HeartbeatMessage)
  }

  private recomputeLeader(): void {
    const now = Date.now()
    const active = [this.id]
    for (const [id, lastSeen] of this.peers) {
      if (now - lastSeen < PEER_TIMEOUT_MS) {
        active.push(id)
      }
    }
    this.leader = active.sort()[0] === this.id
  }

  destroy(): void {
    if (this.destroyed) {
      return
    }
    if (this.heartbeatHandle) {
      clearInterval(this.heartbeatHandle)
    }
    // Announce departure before flipping the flag — broadcast() itself checks it.
    this.channel?.postMessage({ id: this.id, leaving: true } satisfies HeartbeatMessage)
    this.destroyed = true
    this.channel?.close()
  }

  isLeader(): boolean {
    return this.leader
  }
}
