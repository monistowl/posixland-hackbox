#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const projectRoot = path.resolve(__dirname, '..')
const wasmOutDir = path.join(projectRoot, 'public', 'wasm')

mkdirSync(wasmOutDir, { recursive: true })

const dockerCheck = spawnSync('docker', ['--version'], { stdio: 'ignore' })
if (dockerCheck.status !== 0) {
  console.error('[emscripten] docker is required to run this build script.')
  process.exit(dockerCheck.status ?? 1)
}

const image = process.env.EMSDK_IMAGE || 'emscripten/emsdk:3.1.65'
const buildScript = [
  'set -euo pipefail',
  'echo "[emscripten] using image: ' + image + '"',
  'emcc demo.c -O2 -s STANDALONE_WASM=1 -s EXIT_RUNTIME=1 -s EXPORTED_FUNCTIONS=[\'_main\'] -o /work/public/wasm/demo.wasm'
].join('\n')

const args = [
  'run',
  '--rm',
  '-v', `${projectRoot}:/work`,
  '-w', '/work/scripts/emscripten',
  image,
  'bash',
  '-lc',
  buildScript,
]

console.log('[emscripten] starting docker build...')
const child = spawn('docker', args, { stdio: 'inherit' })

child.on('exit', (code, signal) => {
  if (signal) {
    console.error(`[emscripten] build interrupted by signal ${signal}`)
    process.exit(1)
  }
  if (code !== 0) {
    console.error(`[emscripten] build failed with exit code ${code}`)
    process.exit(code ?? 1)
  }
  console.log('[emscripten] build completed successfully')
})
