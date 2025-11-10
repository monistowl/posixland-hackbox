import { Terminal } from 'xterm'
import { FitAddon } from 'xterm-addon-fit'

const clientToken = typeof crypto?.randomUUID === 'function'
  ? crypto.randomUUID()
  : Math.random().toString(36).slice(2)

function sendClientTokenToSW(token: string) {
  if (!('serviceWorker' in navigator)) return
  const controller = navigator.serviceWorker.controller
  if (controller) {
    controller.postMessage({ type: 'register_client', token })
    return
  }
  const handler = () => {
    if (navigator.serviceWorker.controller) {
      navigator.serviceWorker.controller.postMessage({ type: 'register_client', token })
      navigator.serviceWorker.removeEventListener('controllerchange', handler)
    }
  }
  navigator.serviceWorker.addEventListener('controllerchange', handler)
}

// Register SW early so it's ready for preview fetches
async function registerSW(token: string) {
  if ('serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
      await navigator.serviceWorker.ready
      sendClientTokenToSW(token)
      console.log('[SW] registered', reg)
    } catch (e) {
      console.warn('[SW] registration failed', e)
    }
  }
}

function buildPreviewUrl(path: string) {
  const normalized = path.startsWith('/') ? path : `/${path}`
  return `/preview${normalized}`
}

function formatPromptPath(cwd?: string) {
  if (!cwd || cwd === '/home/user') return '~'
  const homePrefix = '/home/user/'
  if (cwd.startsWith(homePrefix)) {
    return `~/${cwd.slice(homePrefix.length)}`
  }
  if (cwd.startsWith('/home/user')) {
    return cwd.replace('/home/user', '~')
  }
  return cwd
}

async function main() {
  await registerSW(clientToken)

  // Terminal setup
  const term = new Terminal({
    cursorBlink: true,
    convertEol: true,
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
    theme: { background: '#000000' }
  })
  const fitAddon = new FitAddon()
  term.loadAddon(fitAddon)

  const termEl = document.getElementById('terminal')!
  term.open(termEl)
  fitAddon.fit()

  // Web Worker (stub POSIX shell)
  const worker = new Worker(new URL('./posixWorker.ts', import.meta.url), { type: 'module' })
  worker.postMessage({ type: 'init', clientToken })

  // Wire terminal <-> worker
  let inputBuffer = ''

  term.onKey(({ key, domEvent }) => {
    const code = domEvent.key
    if (code === 'Enter') {
      term.write('\r\n')
      worker.postMessage({ type: 'stdin', data: inputBuffer })
      inputBuffer = ''
    } else if (code === 'Backspace') {
      if (inputBuffer.length > 0) {
        inputBuffer = inputBuffer.slice(0, -1)
        term.write('\b \b')
      }
    } else if (code.length === 1) {
      inputBuffer += key
      term.write(key)
    }
  })

  const preview = document.getElementById('preview') as HTMLIFrameElement
  const previewPathInput = document.getElementById('previewPath') as HTMLInputElement | null
  const defaultPreviewPath = '/index.html'

  const setPreview = (path?: string) => {
    const requested = path ?? previewPathInput?.value ?? defaultPreviewPath
    const normalized = requested.startsWith('/') ? requested : `/${requested}`
    if (previewPathInput) {
      previewPathInput.value = normalized
    }
    preview.src = buildPreviewUrl(normalized)
  }

  worker.onmessage = (ev) => {
    const msg = ev.data
    if (msg.type === 'stdout') {
      term.write(msg.data.replaceAll('\n', '\r\n'))
    }
    if (msg.type === 'prompt') {
      const promptPath = formatPromptPath(msg.cwd)
      term.write(`\x1b[32mposix.land\x1b[0m:\x1b[34m${promptPath}\x1b[0m$ `)
    }
    if (msg.type === 'open_preview') {
      setPreview(msg.path || defaultPreviewPath)
    }
  }

  // Controls
  document.getElementById('openPreview')!.addEventListener('click', () => {
    setPreview()
  })

  previewPathInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      setPreview()
    }
  })

  document.getElementById('reloadSW')!.addEventListener('click', async () => {
    if (navigator.serviceWorker.controller) {
      navigator.serviceWorker.controller.postMessage({ type: 'reload' })
    }
    // Force the iframe to reload to hit SW again
    if (preview.src && preview.src !== 'about:blank') {
      setPreview(previewPathInput?.value || defaultPreviewPath)
    }
  })

  // Load the default preview once everything is wired up
  setPreview(defaultPreviewPath)

  // Resize terminal on window resize
  window.addEventListener('resize', () => {
    try { fitAddon.fit() } catch {}
  })
}

main().catch((err) => {
  console.error('[main] failed to initialize', err)
})
