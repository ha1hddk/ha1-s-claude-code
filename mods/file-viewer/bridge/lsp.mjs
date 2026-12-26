// Cầu nối LSP: nhận mỗi dòng một yêu cầu JSON ở stdin, trả mỗi dòng một kết quả ở stdout.
// Mỗi thư mục cấu hình (tsconfig/jsconfig) một máy chủ `tsc --lsp`; cả cầu nối tự tắt sau IDLE_MS không ai hỏi.
import { spawn, execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath, pathToFileURL } from 'node:url'

const IDLE_MS = 3 * 60 * 1000
const REQUEST_TIMEOUT_MS = 20_000
const MAX_SERVERS = 2
const MAX_REFERENCES = 200
const ANY_TYPES = fileURLToPath(new URL('./any.d.ts', import.meta.url))
const LANGUAGE_BY_EXTENSION = { ts: 'typescript', mts: 'typescript', cts: 'typescript', tsx: 'typescriptreact', js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascriptreact' }

const servers = new Map()

/** `tsc` có `--lsp` từ TypeScript 7; bản trong dự án thường cũ hơn nên thử cả bản cài chung. */
function findTsc(directory) {
  const candidates = ['tsc']
  for (let folder = directory; ; folder = dirname(folder)) {
    candidates.push(join(folder, 'node_modules/.bin/tsc'))
    if (folder === dirname(folder)) break
  }
  for (const command of candidates) {
    if (command !== 'tsc' && !existsSync(command)) continue
    try {
      const major = Number(/Version (\d+)/.exec(execFileSync(command, ['--version'], { encoding: 'utf8' }))?.[1])
      if (major >= 7) return command
    } catch { /* thử bản kế tiếp */ }
  }
  return null
}

function findConfig(file) {
  for (let folder = dirname(file); ; folder = dirname(folder)) {
    for (const name of ['tsconfig.json', 'jsconfig.json']) if (existsSync(join(folder, name))) return join(folder, name)
    if (existsSync(join(folder, '.git')) || folder === dirname(folder)) return null
  }
}

/**
 * Dự án JavaScript kéo theo kiểu của mọi thư viện (vd googleapis có 165 MB khai báo kiểu) làm máy chủ tốn tới 5 GB.
 * Gửi cho nó một bản cấu hình trong bộ nhớ coi thư viện là `any` và bỏ thư mục test; tệp thật không đổi.
 */
function slimJsConfig(configFile) {
  try {
    const text = readFileSync(configFile, 'utf8').replace(/^\s*\/\/.*$/gm, '')
    const config = JSON.parse(text)
    const options = config.compilerOptions ?? {}
    return JSON.stringify({
      ...config,
      exclude: [...(config.exclude ?? ['node_modules']), '**/tests/**', '**/test/**', '**/__tests__/**'],
      typeAcquisition: { enable: false },
      compilerOptions: { ...options, skipLibCheck: true, maxNodeModuleJsDepth: 0, paths: { ...options.paths, '*': [ANY_TYPES] } },
    })
  } catch {
    return null
  }
}

function startServer(root, configFile) {
  const tsc = findTsc(root)
  if (!tsc) throw new Error('NO_TSC')
  const child = spawn(tsc, ['--lsp', '--stdio'], { cwd: root, env: { ...process.env, GOGC: '60' }, stdio: ['pipe', 'pipe', 'ignore'] })
  const waiting = new Map()
  let nextId = 0
  let buffer = Buffer.alloc(0)
  const write = (message) => {
    const body = JSON.stringify({ jsonrpc: '2.0', ...message })
    child.stdin.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`)
  }
  const server = {
    child,
    openVersions: new Map(),
    isJavaScriptProject: !!configFile?.endsWith('jsconfig.json'),
    usedAt: Date.now(),
    notify: (method, params) => write({ method, params }),
    request: (method, params) => new Promise((resolve, reject) => {
      const id = ++nextId
      const timer = setTimeout(() => { waiting.delete(id); reject(new Error('TIMEOUT')) }, REQUEST_TIMEOUT_MS)
      waiting.set(id, { resolve, reject, timer })
      write({ id, method, params })
    }),
  }
  const stop = (error) => {
    if (servers.get(root) === server) servers.delete(root)
    for (const { reject, timer } of waiting.values()) { clearTimeout(timer); reject(error) }
    waiting.clear()
  }
  child.on('error', stop)
  child.on('exit', () => stop(new Error('SERVER_EXIT')))
  child.stdin.on('error', () => {})
  child.stdout.on('data', (piece) => {
    buffer = Buffer.concat([buffer, piece])
    for (;;) {
      const headerEnd = buffer.indexOf('\r\n\r\n')
      if (headerEnd < 0) return
      const length = Number(/Content-Length: (\d+)/i.exec(buffer.toString('latin1', 0, headerEnd))[1])
      if (buffer.length < headerEnd + 4 + length) return
      const message = JSON.parse(buffer.toString('utf8', headerEnd + 4, headerEnd + 4 + length))
      buffer = buffer.subarray(headerEnd + 4 + length)
      if (message.method && message.id != null) {
        const settings = { disableAutomaticTypeAcquisition: true }
        write({ id: message.id, result: message.method === 'workspace/configuration' ? message.params.items.map(() => settings) : null })
      } else if (message.id != null) {
        const entry = waiting.get(message.id)
        if (!entry) continue
        waiting.delete(message.id)
        clearTimeout(entry.timer)
        message.error ? entry.reject(new Error(message.error.message)) : entry.resolve(message.result)
      }
    }
  })
  server.ready = (async () => {
    const rootUri = pathToFileURL(root).href
    await server.request('initialize', {
      processId: process.pid, rootUri, workspaceFolders: [{ uri: rootUri, name: root }],
      capabilities: { textDocument: { hover: { contentFormat: ['markdown'] }, definition: { linkSupport: false } } },
    })
    server.notify('initialized', {})
    const slim = server.isJavaScriptProject ? slimJsConfig(configFile) : null
    if (slim) server.notify('textDocument/didOpen', { textDocument: { uri: pathToFileURL(configFile).href, languageId: 'jsonc', version: 1, text: slim } })
  })()
  server.ready.catch(() => {})
  return server
}

async function serverFor(file) {
  const configFile = findConfig(file)
  const root = configFile ? dirname(configFile) : dirname(file)
  let server = servers.get(root)
  if (!server) {
    if (servers.size >= MAX_SERVERS) {
      const [oldestRoot, oldest] = [...servers].sort(([, a], [, b]) => a.usedAt - b.usedAt)[0]
      servers.delete(oldestRoot)
      oldest.child.kill()
    }
    server = startServer(root, configFile)
    servers.set(root, server)
  }
  server.usedAt = Date.now()
  await server.ready
  return server
}

const lineCache = new Map()
function lineOf(file, line) {
  if (!lineCache.has(file)) {
    try { lineCache.set(file, readFileSync(file, 'utf8').split(/\r?\n/)) } catch { lineCache.set(file, []) }
  }
  return (lineCache.get(file)[line] ?? '').trim().slice(0, 200)
}

function toPlaces(result) {
  const list = !result ? [] : Array.isArray(result) ? result : [result]
  return list.filter((place) => place.uri.startsWith('file:')).slice(0, MAX_REFERENCES).map((place) => {
    const file = fileURLToPath(place.uri)
    return { file, line: place.range.start.line + 1, text: lineOf(file, place.range.start.line) }
  })
}

function hoverText(hover) {
  const contents = hover?.contents
  if (!contents) return ''
  if (typeof contents === 'string') return contents
  if (Array.isArray(contents)) return contents.map((part) => (typeof part === 'string' ? part : part.value)).join('\n\n')
  return contents.value ?? ''
}

async function describeSymbol({ file, text, line, column }) {
  const server = await serverFor(file)
  const uri = pathToFileURL(file).href
  const opened = server.openVersions.get(file)
  if (!opened) {
    server.openVersions.set(file, { version: 1, text })
    server.notify('textDocument/didOpen', { textDocument: { uri, languageId: LANGUAGE_BY_EXTENSION[file.split('.').pop()] ?? 'typescript', version: 1, text } })
  } else if (opened.text !== text) {
    const version = opened.version + 1
    server.openVersions.set(file, { version, text })
    server.notify('textDocument/didChange', { textDocument: { uri, version }, contentChanges: [{ text }] })
  }
  lineCache.clear()
  const at = { textDocument: { uri }, position: { line: line - 1, character: column } }
  const [hover, definitions, references] = await Promise.all([
    server.request('textDocument/hover', at),
    server.request('textDocument/definition', at),
    server.request('textDocument/references', { ...at, context: { includeDeclaration: false } }),
  ])
  return { hover: hoverText(hover), definitions: toPlaces(definitions), references: toPlaces(references), isWithoutTests: server.isJavaScriptProject }
}

/** Claude vừa sửa tệp: báo máy chủ đọc lại. */
function markChanged(files) {
  for (const server of servers.values()) {
    server.notify('workspace/didChangeWatchedFiles', { changes: files.map((file) => ({ uri: pathToFileURL(file).href, type: 2 })) })
  }
}

function shutDown() {
  for (const server of servers.values()) server.child.kill()
  process.exit(0)
}
let idleTimer = setTimeout(shutDown, IDLE_MS)

createInterface({ input: process.stdin }).on('line', async (row) => {
  clearTimeout(idleTimer)
  idleTimer = setTimeout(shutDown, IDLE_MS)
  const request = JSON.parse(row)
  if (request.changed) return markChanged(request.changed)
  let answer
  try { answer = { id: request.id, ...(await describeSymbol(request)) } } catch (error) { answer = { id: request.id, error: error.message } }
  process.stdout.write(JSON.stringify(answer) + '\n')
}).on('close', shutDown)
process.on('SIGTERM', shutDown)
