class FileEntry {
  constructor(public path: string, public data: string) {}
}

class HttpResponse {
  constructor(public status: i32, public body: string, public contentType: string = 'text/html; charset=utf-8') {}
}

const files = new Array<FileEntry>()
const directories = new Array<string>()
let cwd = '/home/user'

const HEX_DIGITS = '0123456789abcdef'

function hex4(value: i32): string {
  let result = ''
  for (let shift = 12; shift >= 0; shift -= 4) {
    const nibble = (value >> shift) & 0xf
    result += HEX_DIGITS.charAt(nibble)
  }
  return result
}

function jsonString(value: string): string {
  let out = '"'
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    switch (code) {
      case 8: out += '\\\\b'; break
      case 9: out += '\\\\t'; break
      case 10: out += '\\\\n'; break
      case 12: out += '\\\\f'; break
      case 13: out += '\\\\r'; break
      case 34: out += '\\\\\"'; break
      case 92: out += '\\\\\\\\'; break
      default:
        if (code < 32) {
          out += '\\\\u' + hex4(code)
        } else {
          out += String.fromCharCode(code)
        }
        break
    }
  }
  return out + '"'
}

function addDirectory(path: string): void {
  if (!path.length) return
  if (directories.indexOf(path) === -1) {
    directories.push(path)
  }
}

function stripLeadingSlashes(value: string): string {
  let index = 0
  while (index < value.length && value.charCodeAt(index) === 47) {
    index++
  }
  return value.slice(index)
}

function ensureDirHierarchy(path: string): void {
  if (!path.length || path === '/') {
    addDirectory('/')
    return
  }
  addDirectory('/')
  const parts = stripLeadingSlashes(path).split('/')
  let cursor = ''
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]
    if (!part.length) continue
    cursor += '/' + part
    addDirectory(cursor)
  }
}

function hasDirectory(path: string): bool {
  return directories.indexOf(path) !== -1
}

function findFileIndex(path: string): i32 {
  for (let i = 0; i < files.length; i++) {
    if (files[i].path === path) return i
  }
  return -1
}

function readFile(path: string): string | null {
  const idx = findFileIndex(path)
  if (idx === -1) return null
  return files[idx].data
}

function writeFile(path: string, data: string): void {
  const idx = findFileIndex(path)
  if (idx === -1) {
    files.push(new FileEntry(path, data))
  } else {
    files[idx].data = data
  }
  ensureDirHierarchy(parentDir(path))
}

function parentDir(path: string): string {
  if (path === '/' || !path.length) return '/'
  const idx = path.lastIndexOf('/')
  if (idx <= 0) return '/'
  return path.slice(0, idx)
}

function normalize(path: string): string {
  if (!path.length) return '/'
  const parts = path.split('/')
  const stack = new Array<string>()
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]
    if (!part.length || part === '.') continue
    if (part === '..') {
      if (stack.length) stack.pop()
    } else {
      stack.push(part)
    }
  }
  return stack.length ? '/' + stack.join('/') : '/'
}

function resolvePath(input: string): string {
  if (!input.length || input === '.') return cwd
  if (input === '~') return '/home/user'
  if (input.startsWith('/')) return normalize(input)
  return normalize(cwd + '/' + input)
}

function ensurePathWithinWWW(path: string): string {
  let abs = path.length ? resolvePath(path) : '/www/index.html'
  if (!abs.startsWith('/www')) {
    abs = normalize('/www/' + stripLeadingSlashes(path))
  }
  if (hasDirectory(abs)) {
    abs = normalize(abs + '/index.html')
  }
  return abs
}

function listEntries(path: string): Array<string> {
  const result = new Array<string>()
  const prefix = path === '/' ? '/' : path + '/'
  for (let i = 0; i < directories.length; i++) {
    const dir = directories[i]
    if (dir === path) continue
    if (!dir.startsWith(prefix)) continue
    const rest = dir.slice(prefix.length)
    if (!rest.length) continue
    const slash = rest.indexOf('/')
    const name = slash === -1 ? rest : rest.slice(0, slash)
    const display = name + '/'
    if (result.indexOf(display) === -1) result.push(display)
  }
  for (let i = 0; i < files.length; i++) {
    const file = files[i]
    if (file.path === path) continue
    if (!file.path.startsWith(prefix)) continue
    const rest = file.path.slice(prefix.length)
    if (!rest.length) continue
    const slash = rest.indexOf('/')
    const name = slash === -1 ? rest : rest.slice(0, slash)
    if (result.indexOf(name) === -1) result.push(name)
  }
  result.sort()
  return result
}

function splitArgs(text: string): Array<string> {
  const args = new Array<string>()
  let current = ''
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code === 32 || code === 9) {
      if (current.length) {
        args.push(current)
        current = ''
      }
    } else {
      current += String.fromCharCode(code)
    }
  }
  if (current.length) args.push(current)
  return args
}

function shellResponse(stdout: string, openPreview: string = ''): string {
  let result = '{"stdout":' + jsonString(stdout) + ',"cwd":' + jsonString(cwd)
  if (openPreview.length) {
    result += ',"openPreview":' + jsonString(openPreview)
  }
  return result + '}'
}

function helpMessage(): string {
  return [
    'Busybox (WASM) commands:',
    '  help                  Show this help',
    '  pwd                   Print working directory',
    '  ls [path]             List files or directories',
    '  cd <path>             Change directory',
    '  cat <file>            Print file contents',
    '  write <file> <text>   Overwrite a file',
    '  mkdir <dir>           Create a directory',
    '  preview [path]        Load /www file in the preview iframe',
    '  echo <text...>        Print a line of text',
    '  date                  Show current timestamp',
    '',
    'Tips:',
    '  /www holds the previewed web app.',
    '  Use `preview about` or other paths to reload the iframe.',
  ].join('\n')
}

function ensureDefaultFiles(): void {
  ensureDirHierarchy('/home/user')
  ensureDirHierarchy('/www')
  ensureDirHierarchy('/cgi')

  writeFile('/README.txt', [
    'Welcome to the POSIX.land Hackbox WASM toolchain!\n',
    'Commands to try:\n',
    '  ls /www\n',
    '  cat /www/index.html\n',
    '  write /www/style.css body { background: #111; color: #eee; }\n',
    '  preview index.html\n'
  ].join(''))

  writeFile('/home/user/notes.txt', [
    '# Scratchpad',
    '',
    '- Update files under /www to change the preview',
    '- Try `preview /www/about.html` to navigate pages',
    '- Use `mkdir` + `write` to add more content'
  ].join('\n'))

  writeFile('/www/index.html', `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>POSIX.land Local Preview</title>
    <link rel="stylesheet" href="/preview/style.css" />
    <script type="module" src="/preview/app.js" defer></script>
  </head>
  <body>
    <header>
      <h1>POSIX.land /www/index.html</h1>
      <p>This page is served via the WASM busybox + darkhttpd toolchain.</p>
    </header>
    <nav>
      <a href="/preview/index.html">Home</a>
      <a href="/preview/about.html">About</a>
      <a href="/preview/cgi/hello?name=Hackbox">CGI Demo</a>
    </nav>
    <main>
      <section>
        <h2>Live clock</h2>
        <p id="clock">Loading current time...</p>
      </section>
      <section>
        <h2>What to try next</h2>
        <ul>
          <li>Edit <code>/www/style.css</code> to restyle this page.</li>
          <li>Add new HTML files under <code>/www</code>.</li>
          <li>Fetch <code>/preview/cgi/time</code> from <code>app.js</code>.</li>
        </ul>
      </section>
    </main>
  </body>
</html>
`)

  writeFile('/www/about.html', `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>About POSIX.land</title>
    <link rel="stylesheet" href="/preview/style.css" />
  </head>
  <body>
    <header>
      <h1>About This Demo</h1>
      <p>The iframe is powered by a Service Worker + darkhttpd.wasm stub.</p>
    </header>
    <main>
      <p>In SPEC_V1, this routing is handled by darkhttpd + gw.</p>
      <p>Here, AssemblyScript simulates the busybox/darkhttpd toolchain.</p>
    </main>
  </body>
</html>
`)

  writeFile('/www/style.css', `:root {
  font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
  color: #222;
  background: #f7f7f7;
}

body {
  margin: 0;
  padding: 16px;
}

header {
  border-bottom: 1px solid #ddd;
  margin-bottom: 16px;
}

nav {
  display: flex;
  gap: 12px;
  margin-bottom: 20px;
}

nav a {
  color: #0059ff;
  text-decoration: none;
}

main {
  display: grid;
  gap: 16px;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
}

section {
  border: 1px solid #eee;
  border-radius: 8px;
  padding: 12px;
  background: white;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.05);
}
`)

  writeFile('/www/app.js', `const clockEl = document.getElementById('clock')

async function refreshClock() {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
    const res = await fetch('/preview/cgi/time?tz=' + encodeURIComponent(tz))
    const data = await res.json()
    if (clockEl) {
      clockEl.textContent = data.now + ' (' + data.tz + ')'
    }
  } catch (err) {
    if (clockEl) {
      clockEl.textContent = 'Failed to load time: ' + err
    }
  }
}

refreshClock()
setInterval(refreshClock, 10000)
`)
}

ensureDefaultFiles()

function buildError(message: string): string {
  return shellResponse(message)
}

function lsCommand(arg: string): string {
  const target = arg.length ? resolvePath(arg) : cwd
  if (findFileIndex(target) !== -1 && !hasDirectory(target)) {
    const nameIdx = target.lastIndexOf('/')
    const name = nameIdx === -1 ? target : target.slice(nameIdx + 1)
    return shellResponse(name)
  }
  if (!hasDirectory(target)) {
    return shellResponse('ls: ' + arg + ': No such file or directory')
  }
  const entries = listEntries(target)
  return shellResponse(entries.join('\n'))
}

function catCommand(arg: string): string {
  if (!arg.length) return shellResponse('usage: cat <file>')
  const target = resolvePath(arg)
  if (hasDirectory(target)) {
    return shellResponse('cat: ' + arg + ': Is a directory')
  }
  const data = readFile(target)
  if (data === null) {
    return shellResponse('cat: ' + arg + ': No such file')
  }
  return shellResponse(data)
}

function writeCommand(rest: string): string {
  const trimmed = rest.trim()
  if (!trimmed.length) return shellResponse('usage: write <file> <text...>')
  const space = trimmed.indexOf(' ')
  if (space === -1) return shellResponse('usage: write <file> <text...>')
  const targetArg = trimmed.slice(0, space)
  const data = trimmed.slice(space + 1)
  if (!data.length) return shellResponse('write: nothing to write')
  const target = resolvePath(targetArg)
  if (hasDirectory(target)) {
    return shellResponse('write: ' + targetArg + ': Is a directory')
  }
  writeFile(target, data)
  return shellResponse('wrote ' + data.length.toString() + ' bytes to ' + target)
}

function mkdirCommand(arg: string): string {
  if (!arg.length) return shellResponse('usage: mkdir <path>')
  const target = resolvePath(arg)
  ensureDirHierarchy(target)
  return shellResponse('')
}

function cdCommand(arg: string): string {
  const target = arg.length ? resolvePath(arg) : '/home/user'
  if (!hasDirectory(target)) {
    return shellResponse('cd: ' + arg + ': Not a directory')
  }
  cwd = target
  return shellResponse('')
}

function previewCommand(arg: string): string {
  const target = ensurePathWithinWWW(arg)
  const body = readFile(target)
  if (body === null) {
    return shellResponse('preview: missing file ' + target)
  }
  let route = target.slice(4)
  if (!route.length) route = '/'
  const display = route.startsWith('/') ? route : '/' + route
  return shellResponse('Preview requested for ' + display, display)
}

function echoCommand(rest: string): string {
  return shellResponse(rest)
}

function dateCommand(): string {
  return shellResponse(Date.now().toString())
}

export function busybox_handleCommand(input: string): string {
  const trimmed = input.trim()
  if (!trimmed.length) return shellResponse('')
  const space = trimmed.indexOf(' ')
  const cmd = space === -1 ? trimmed : trimmed.slice(0, space)
  const rest = space === -1 ? '' : trimmed.slice(space + 1)
  const args = splitArgs(rest)
  switch (cmd) {
    case 'help': return shellResponse(helpMessage())
    case 'pwd': return shellResponse(cwd)
    case 'ls': return lsCommand(args.length ? args[0] : '')
    case 'cat': return catCommand(args.length ? args[0] : '')
    case 'write': return writeCommand(rest)
    case 'mkdir': return mkdirCommand(args.length ? args[0] : '')
    case 'cd': {
      const result = cdCommand(args.length ? args[0] : '')
      return result
    }
    case 'preview': return previewCommand(args.length ? args[0] : '')
    case 'echo': return echoCommand(rest)
    case 'date': return dateCommand()
    default: return shellResponse(cmd + ': command not found (try `help`)')
  }
}

export function busybox_currentDir(): string {
  return cwd
}

export function busybox_motd(): string {
  return [
    'Welcome to the POSIX.land Hackbox WASM toolchain!',
    'Busybox + darkhttpd are stubbed in AssemblyScript and share an in-memory FS.',
    'Edit files under /www, then run `preview` (or use the preview controls).'
  ].join('\n')
}

function detectContentType(path: string): string {
  if (path.endsWith('.html')) return 'text/html; charset=utf-8'
  if (path.endsWith('.css')) return 'text/css; charset=utf-8'
  if (path.endsWith('.js')) return 'application/javascript; charset=utf-8'
  if (path.endsWith('.json')) return 'application/json; charset=utf-8'
  if (path.endsWith('.txt')) return 'text/plain; charset=utf-8'
  return 'text/plain; charset=utf-8'
}

class QueryParam {
  constructor(public key: string, public value: string) {}
}

function parseQuery(query: string): Array<QueryParam> {
  const params = new Array<QueryParam>()
  if (!query.length) return params
  const pairs = query.split('&')
  for (let i = 0; i < pairs.length; i++) {
    const pair = pairs[i]
    if (!pair.length) continue
    const eq = pair.indexOf('=')
    if (eq === -1) {
      params.push(new QueryParam(pair, ''))
    } else {
      const key = pair.slice(0, eq)
      const value = pair.slice(eq + 1)
      params.push(new QueryParam(key, value))
    }
  }
  return params
}

function queryValue(params: Array<QueryParam>, key: string, fallback: string): string {
  for (let i = 0; i < params.length; i++) {
    if (params[i].key === key) return params[i].value
  }
  return fallback
}

function serveStatic(route: string): HttpResponse {
  let normalized = route
  if (!normalized.length || normalized === '/') normalized = '/index.html'
  else if (normalized.endsWith('/')) normalized += 'index.html'
  else if (normalized.indexOf('.') === -1) normalized += '.html'
  const fsPath = normalize('/www' + normalized)
  const body = readFile(fsPath)
  if (body === null) {
    return new HttpResponse(404, '<!doctype html><h1>404</h1><p>' + fsPath + ' not found.</p>')
  }
  return new HttpResponse(200, body, detectContentType(fsPath))
}

function handleCgi(route: string, query: string): HttpResponse {
  const params = parseQuery(query)
  if (route === '/cgi/hello') {
    const name = queryValue(params, 'name', 'Friend')
    const body = '<!doctype html><h1>Hello, ' + name + '!</h1><p>This HTML came from darkhttpd.wasm stub.</p>'
    return new HttpResponse(200, body)
  }
  if (route === '/cgi/time') {
    const tz = queryValue(params, 'tz', 'UTC')
    const jsonBody = '{"now":' + jsonString(Date.now().toString()) + ',"tz":' + jsonString(tz) + '}'
    return new HttpResponse(200, jsonBody, 'application/json; charset=utf-8')
  }
  const body = '<!doctype html><h1>Unknown CGI script: ' + route + '</h1>'
  return new HttpResponse(404, body)
}

function httpResponseToJSON(res: HttpResponse): string {
  return '{' +
    '"status":' + res.status.toString() +
    ',"body":' + jsonString(res.body) +
    ',"contentType":' + jsonString(res.contentType) +
  '}'
}

export function darkhttpd_handleRequest(path: string, query: string): string {
  const route = path.length ? path : '/'
  if (route.startsWith('/cgi/')) {
    return httpResponseToJSON(handleCgi(route, query))
  }
  return httpResponseToJSON(serveStatic(route))
}
