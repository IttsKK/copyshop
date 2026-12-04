import type { Box, Link } from './link'
import { SERVER } from './transfer'

/** Who is connected to a link's doorbell right now. */
export interface Present {
  computer: boolean
  /** The phones' ids. */
  phones: string[]
}

export interface Bell {
  /** Connected to the doorbell now (rings come at once). */
  connected(): boolean
  /** Connect again now if it isn't (the app came back to the front). */
  wake(): void
  close(): void
}

/** A keep-alive every 25 s (answered by the server without waking the doorbell); no answer in 10 s: connected again. */
const PING_MS = 25_000
const PONG_MS = 10_000

/**
 * A side's line to its link's doorbell (server/src/bell.ts): while it's
 * connected, a message left in `as`'s box rings here at once, and who else is
 * connected is heard as it changes. Lost (offline, asleep, the server
 * restarted): connected again after 1, 2, 4… up to 30 s, and `onOpen` hears
 * each time, so the side reads its box for anything left in between.
 */
export function openBell(link: Link, as: Box, on: { ring: () => void; present?: (p: Present) => void; open?: () => void; lost?: () => void }): Bell {
  const url = `${SERVER.replace(/^http/, 'ws')}/v1/links/${link.id}/bell?as=${encodeURIComponent(as)}`
  let ws: WebSocket | null = null
  let closed = false
  let isOpen = false
  let wait = 1000
  let retry: ReturnType<typeof setTimeout> | null = null
  let ping: ReturnType<typeof setInterval> | null = null
  let pong: ReturnType<typeof setTimeout> | null = null

  const clear = () => {
    if (ping) clearInterval(ping)
    if (pong) clearTimeout(pong)
    ping = pong = null
  }
  const lose = () => {
    clear()
    const was = isOpen
    isOpen = false
    const old = ws
    ws = null
    if (old) {
      old.onopen = old.onmessage = old.onclose = old.onerror = null
      try {
        old.close()
      } catch {
        /* already closed */
      }
    }
    if (was) on.lost?.()
    if (closed || retry) return
    retry = setTimeout(() => {
      retry = null
      connect()
    }, wait)
    wait = Math.min(wait * 2, 30_000)
  }
  const connect = () => {
    if (closed || ws) return
    try {
      ws = new WebSocket(url)
    } catch {
      ws = null
      lose()
      return
    }
    ws.onopen = () => {
      isOpen = true
      wait = 1000
      on.open?.()
      ping = setInterval(() => {
        try {
          ws?.send('ping')
        } catch {
          lose()
          return
        }
        if (!pong) pong = setTimeout(lose, PONG_MS)
      }, PING_MS)
    }
    ws.onmessage = (e) => {
      const text = String(e.data)
      if (text === 'pong') {
        if (pong) clearTimeout(pong)
        pong = null
        return
      }
      try {
        const m = JSON.parse(text) as { ring?: string; here?: Present }
        if (m.ring) on.ring()
        if (m.here && on.present) on.present({ computer: !!m.here.computer, phones: Array.isArray(m.here.phones) ? m.here.phones : [] })
      } catch {
        /* not ours */
      }
    }
    ws.onclose = lose
    ws.onerror = lose
  }
  connect()

  return {
    connected: () => isOpen,
    wake: () => {
      if (closed) return
      if (isOpen) {
        // Back from the background: the socket may have died while the app was asleep.
        try {
          ws?.send('ping')
          if (!pong) pong = setTimeout(lose, PONG_MS)
        } catch {
          lose()
        }
        return
      }
      if (retry) clearTimeout(retry)
      retry = null
      wait = 1000
      connect()
    },
    close: () => {
      closed = true
      if (retry) clearTimeout(retry)
      lose()
    },
  }
}
