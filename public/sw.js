// Service Worker that intercepts /preview/* and round-trips to the Worker via BroadcastChannel.
// This imitates how a WASM httpd + CGI might be hooked up in the final design.

const bc = new BroadcastChannel('gw')

// Keep track of pending requests by id
const pending = new Map()

// Map SW client ids -> client tokens provided by each tab
const clientTokens = new Map()

self.addEventListener('install', (e) => {
  self.skipWaiting()
})

self.addEventListener('activate', (e) => {
  e.waitUntil(self.clients.claim())
})

self.addEventListener('message', (e) => {
  const msg = e.data
  if (msg?.type === 'reload') {
    // no-op: placeholder for future cache bust, etc.
  }
  if (msg?.type === 'register_client') {
    const source = e.source
    const token = msg.token
    if (source && 'id' in source && token) {
      clientTokens.set(source.id, token)
    }
  }
})

bc.addEventListener('message', (ev) => {
  const msg = ev.data
  if (msg && msg.type === 'preview_response' && msg.id && pending.has(msg.id)) {
    const entry = pending.get(msg.id)
    if (!entry || entry.token !== msg.token) {
      return
    }
    pending.delete(msg.id)
    const headers = new Headers(msg.headers || {})
    if (!headers.has('content-type')) {
      headers.set('Content-Type', 'text/html; charset=utf-8')
    }
    entry.resolve(new Response(msg.body ?? '', {
      status: msg.status ?? 200,
      headers
    }))
  }
})

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)

  if (url.pathname.startsWith('/preview/')) {
    event.respondWith(new Promise((resolve) => {
      const clientId = event.clientId
      const token = clientId ? clientTokens.get(clientId) : null
      if (!token) {
        resolve(new Response(`<!doctype html><p>Preview unavailable: missing client token.</p>`, { status: 403, headers: { 'Content-Type': 'text/html' } }))
        return
      }
      const id = Math.random().toString(36).slice(2)
      pending.set(id, { resolve, token })
      bc.postMessage({
        type: 'preview_request',
        url: url.pathname + url.search,
        id,
        token,
        method: event.request.method
      })
      // If no response within 3 seconds, fallback to a default page
      setTimeout(() => {
        if (pending.has(id)) {
          pending.delete(id)
          resolve(new Response(`<!doctype html><p>SW timeout awaiting CGI response for ${url.pathname}</p>`, { status: 504, headers: { 'Content-Type': 'text/html' } }))
        }
      }, 3000)
    }))
    return
  }
})
