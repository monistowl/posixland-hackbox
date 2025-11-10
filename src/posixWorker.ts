import { instantiate, instantiateStreaming, type ASUtil } from '@assemblyscript/loader'

const bc = new BroadcastChannel('gw')

interface ToolchainExports {
  memory: WebAssembly.Memory
  busybox_handleCommand(inputPtr: number): number
  busybox_currentDir(): number
  busybox_motd(): number
  darkhttpd_handleRequest(pathPtr: number, queryPtr: number): number
}

type ToolchainInstance = ASUtil & ToolchainExports

type ShellResult = {
  stdout?: string
  cwd?: string
  openPreview?: string
}

type HttpResult = {
  status: number
  body: string
  contentType: string
}

let clientToken: string | null = null
let toolchainPromise: Promise<ToolchainInstance> | null = null

async function loadToolchain(): Promise<ToolchainInstance> {
  if (toolchainPromise) return toolchainPromise
  toolchainPromise = (async () => {
    const imports = {}
    try {
      const { exports } = await instantiateStreaming<ToolchainExports>(fetch('/wasm/toolchain.wasm'), imports)
      return exports
    } catch (err) {
      console.warn('[toolchain] instantiateStreaming failed, retrying with ArrayBuffer', err)
      const response = await fetch('/wasm/toolchain.wasm')
      const buffer = await response.arrayBuffer()
      const { exports } = await instantiate<ToolchainExports>(buffer, imports)
      return exports
    }
  })()
  return toolchainPromise
}

function pinString(instance: ToolchainInstance, value: string): number {
  return instance.__pin(instance.__newString(value))
}

function readAndRelease(instance: ToolchainInstance, ptr: number): string {
  const text = instance.__getString(ptr)
  instance.__unpin(ptr)
  return text
}

async function runBusybox(line: string): Promise<ShellResult> {
  const toolchain = await loadToolchain()
  const inputPtr = pinString(toolchain, line)
  const resultPtr = toolchain.__pin(toolchain.busybox_handleCommand(inputPtr))
  toolchain.__unpin(inputPtr)
  const json = readAndRelease(toolchain, resultPtr)
  return JSON.parse(json)
}

function splitPreviewUrl(value: string): { path: string; query: string } {
  const url = new URL(value, 'https://posix.land')
  let path = url.pathname.startsWith('/preview')
    ? url.pathname.slice('/preview'.length)
    : url.pathname
  if (!path.length) path = '/'
  const query = url.search.length > 1 ? url.search.slice(1) : ''
  return { path, query }
}

async function runDarkhttpd(urlValue: string): Promise<HttpResult> {
  const toolchain = await loadToolchain()
  const { path, query } = splitPreviewUrl(urlValue)
  const pathPtr = pinString(toolchain, path)
  const queryPtr = pinString(toolchain, query)
  const responsePtr = toolchain.__pin(toolchain.darkhttpd_handleRequest(pathPtr, queryPtr))
  toolchain.__unpin(pathPtr)
  toolchain.__unpin(queryPtr)
  const json = readAndRelease(toolchain, responsePtr)
  return JSON.parse(json)
}

function ensureTrailingNewline(text: string): string {
  return text.endsWith('\n') ? text : `${text}\n`
}

function postPrompt(cwd: string | undefined) {
  postMessage({ type: 'prompt', cwd: cwd ?? '/home/user' })
}

async function initializeToolchain() {
  try {
    const toolchain = await loadToolchain()
    const motd = readAndRelease(toolchain, toolchain.__pin(toolchain.busybox_motd()))
    postMessage({ type: 'stdout', data: ensureTrailingNewline(motd) })
    const currentDir = readAndRelease(toolchain, toolchain.__pin(toolchain.busybox_currentDir()))
    postPrompt(currentDir)
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    postMessage({ type: 'stdout', data: `[toolchain] failed to initialize: ${message}\n` })
    postPrompt('/home/user')
  }
}

initializeToolchain().catch((err) => {
  console.error('[toolchain] init failed', err)
})

async function handleStdin(data: string) {
  try {
    const result = await runBusybox(data)
    const output = result.stdout ?? ''
    postMessage({ type: 'stdout', data: ensureTrailingNewline(output) })
    if (result.openPreview) {
      postMessage({ type: 'open_preview', path: result.openPreview })
    }
    postPrompt(result.cwd)
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    postMessage({ type: 'stdout', data: `[toolchain] ${message}\n` })
    postPrompt('/home/user')
  }
}

;(self as any).onmessage = (event: MessageEvent) => {
  const msg = event.data
  if (msg?.type === 'init') {
    clientToken = msg.clientToken || null
    return
  }
  if (msg?.type === 'stdin') {
    void handleStdin(msg.data || '')
  }
}

bc.onmessage = (event) => {
  const msg = event.data
  if (msg?.type === 'preview_request') {
    void handlePreviewRequest(msg)
  }
}

async function handlePreviewRequest(msg: any) {
  if (!clientToken || msg.token !== clientToken) {
    return
  }
  try {
    const response = await runDarkhttpd(msg.url)
    bc.postMessage({
      type: 'preview_response',
      id: msg.id,
      token: clientToken,
      status: response.status,
      body: response.body,
      headers: { 'Content-Type': response.contentType }
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    bc.postMessage({
      type: 'preview_response',
      id: msg.id,
      token: clientToken,
      status: 500,
      body: `<!doctype html><p>darkhttpd.wasm error: ${message}</p>`,
      headers: { 'Content-Type': 'text/html; charset=utf-8' }
    })
  }
}

postMessage({ type: 'stdout', data: 'Booting busybox/darkhttpd WASM toolchain...\n' })
