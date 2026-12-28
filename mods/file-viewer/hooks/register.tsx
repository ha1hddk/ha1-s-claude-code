import type { EngineInterface, Register, RenderElement } from 'claude-code'

import { readReply } from './links'
import type { Block, FileLink, FileTarget, Line, Piece } from './links'
import { isBinary, isCodeForLsp, layOut, maskSecrets, spacerHeights, tokenize } from './source'
import type { Row, Token, TokenKind } from './source'

const PANE = 'file-viewer'
const PANE_COLUMNS = 90
const MAX_FILE_BYTES = 2 * 1024 * 1024
const INDEX_REFRESH_MS = 10_000
/** Số hàng vẽ dư trên dưới phần đang thấy, để cuộn không lộ khoảng trống. */
const OVERSCAN_ROWS = 60
const MAX_LISTED_REFERENCES = 60
const REDRAW_MS = 60

const COLORS: Record<Exclude<TokenKind, 'plain' | 'name'>, string> = {
  keyword: '#c792ea', string: '#c3e88d', number: '#f78c6c', comment: '#7f8c98', property: '#82aaff',
}
const TARGET_LINE_BACKGROUND = '#3a3f4b'

type Place = { file: string; line: number; text: string }
type SymbolInfo = {
  name: string
  line: number
  column: number
  status: 'loading' | 'ready' | 'failed'
  error?: string
  hover?: string
  definitions?: Place[]
  references?: Place[]
  isWithoutTests?: boolean
  isListingReferences: boolean
}
type FileView = {
  kind: 'file'
  path: string
  targetLine?: number
  text: string
  problem?: string
  hasSecrets: boolean
  isRevealed: boolean
  symbol?: SymbolInfo
  /** Hàng cần đưa lên đầu khung. Giữ tới khi người dùng tự cuộn: trước lúc đó `scroll.offset` có thể còn là của tệp trước. */
  pendingRow?: number
  /** Mốc vẽ ở `pendingRow`. Mỗi lần nhảy một tên: `$.ui.scroll` chờ được mốc chưa vẽ, còn mốc trùng tên thì nó cuộn theo hình cũ. */
  anchor?: string
  offset: number
  laidOut?: { columns: number; isRevealed: boolean; rows: Row[] }
}
type PickView = { kind: 'pick'; name: string; line?: number; candidates: string[] }
type View = FileView | PickView
type Bridge = { token: Parameters<EngineInterface['process']['read']>[0]['token']; waiting: Map<number, (answer: BridgeAnswer) => void> }
type BridgeAnswer = { id?: number; error?: string; hover?: string; definitions?: Place[]; references?: Place[]; isWithoutTests?: boolean }

let root = ''
let cwd = ''
let home = ''
const pathsByName = new Map<string, string[]>()
let indexedAt = 0
let indexing: Promise<void> | null = null
/** Tệp Claude vừa đọc hay sửa: trùng tên thì ưu tiên tệp này. */
const recentPaths: string[] = []
const readReplies = new Map<string, Block[] | null>()
const history: View[] = []
let bridge: Bridge | null = null
let openingBridge: Promise<Bridge> | null = null
let nextRequestId = 0
let nextAnchor = 0

let preparing: Promise<void> | null = null

/** Nơi nào cần biết thư mục dự án thì tự gọi: lúc mod nạp lại, câu trả lời cũ được vẽ trước khi `session.start` chạy xong. */
function prepare($: EngineInterface): Promise<void> {
  preparing ??= (async () => {
    cwd = await $.session.cwd()
    root = (await $.session.repo())?.root ?? cwd
    home = (await $.env.get('HOME')) ?? ''
  })()
  return preparing
}

async function indexFiles($: EngineInterface): Promise<void> {
  indexing ??= (async () => {
    try {
      const { stdout } = await $.process.run(['git', 'ls-files', '-co', '--exclude-standard', '-z'], { cwd: root, timeoutMs: 10_000 })
      pathsByName.clear()
      for (const path of stdout.split('\0')) {
        if (!path) continue
        const name = path.slice(path.lastIndexOf('/') + 1)
        const sameName = pathsByName.get(name)
        if (sameName) sameName.push(`${root}/${path}`)
        else pathsByName.set(name, [`${root}/${path}`])
      }
    } catch { /* không phải kho git: chỉ nhận đường dẫn có thật */ }
    indexedAt = Date.now()
    indexing = null
  })()
  return indexing
}

async function isFile($: EngineInterface, path: string): Promise<boolean> {
  try { return (await $.fs.stat(path)).kind === 'file' } catch { return false }
}

async function findFiles($: EngineInterface, name: string): Promise<string[]> {
  if (name.startsWith('~/')) return home && (await isFile($, home + name.slice(1))) ? [home + name.slice(1)] : []
  if (name.startsWith('/')) return (await isFile($, name)) ? [name] : []
  const relative = name.replace(/^\.\//, '')
  if (relative.includes('/')) {
    for (const base of new Set([root, cwd])) if (await isFile($, `${base}/${relative}`)) return [`${base}/${relative}`]
  }
  if (relative.startsWith('../')) return []
  if (indexedAt === 0) await indexFiles($)
  const fileName = relative.slice(relative.lastIndexOf('/') + 1)
  const isMatch = (path: string) => path.endsWith('/' + relative)
  let matches = (pathsByName.get(fileName) ?? []).filter(isMatch)
  if (matches.length === 0 && Date.now() - indexedAt > INDEX_REFRESH_MS) {
    await indexFiles($)
    matches = (pathsByName.get(fileName) ?? []).filter(isMatch)
  }
  const recent = recentPaths.filter(isMatch)
  if (recent.length === 1 && matches.length !== 1) return recent
  if (matches.length === 0 && (await isFile($, `${cwd}/${relative}`))) return [`${cwd}/${relative}`]
  return [...new Set([...recent, ...matches])]
}

/** Tên tệp là đủ để nhận ra; `index.js` thì cần thêm thư mục. */
function briefPath(path: string): string {
  const parts = path.split('/')
  return parts.slice(/^index\./.test(parts.at(-1)!) ? -2 : -1).join('/')
}

function shortPath(path: string): string {
  if (path.startsWith(root + '/')) return path.slice(root.length + 1)
  return home && path.startsWith(home + '/') ? '~' + path.slice(home.length) : path
}

async function loadFile($: EngineInterface, { path, line }: FileTarget): Promise<FileView> {
  const view: FileView = { kind: 'file', path, targetLine: line, text: '', hasSecrets: false, isRevealed: false, offset: 0 }
  try {
    const { size } = await $.fs.stat(path)
    if (size > MAX_FILE_BYTES) return { ...view, problem: `The file is not displayed because it is too large (${(size / 1024 / 1024).toFixed(1)} MB, limit 2 MB).` }
    const text = await $.fs.read(path)
    if (isBinary(text)) return { ...view, problem: 'The file is not displayed because it is binary.' }
    return { ...view, text, hasSecrets: maskSecrets(path, text).hasSecrets }
  } catch {
    return { ...view, problem: 'The file could not be opened. It may have been deleted or renamed.' }
  }
}

async function show($: EngineInterface, view: View): Promise<void> {
  history.push(view)
  $.ui.invalidate('ui.render')
  await $.ui.open({ id: PANE, title: 'File', focus: true, closeOnEscape: true, columns: PANE_COLUMNS })
}

async function openFile($: EngineInterface, target: FileTarget): Promise<void> {
  await show($, await loadFile($, target))
}

async function goBack($: EngineInterface): Promise<void> {
  history.pop()
  const previous = history.at(-1)
  if (!previous) return $.ui.close({ id: PANE })
  if (previous.kind === 'file') {
    previous.pendingRow = previous.offset
    previous.anchor = undefined
  }
  $.ui.invalidate('ui.render')
}

async function openLink($: EngineInterface, link: FileLink): Promise<void> {
  // Mỗi lần bấm từ khung chat là một lượt xem mới
  history.length = 0
  if (link.candidates.length === 1) return openFile($, { path: link.candidates[0]!, line: link.line })
  await show($, { kind: 'pick', name: link.name, line: link.line, candidates: link.candidates })
}

// ---- LSP

async function openBridge($: EngineInterface): Promise<Bridge> {
  const { token } = await $.process.open({ argv: ['node', `${$.plugin.root}/bridge/lsp.mjs`], cwd: root })
  const opened: Bridge = { token, waiting: new Map() }
  bridge = opened
  void (async () => {
    let buffered = ''
    try {
      for (;;) {
        const piece = await $.process.read({ token })
        if ('exit' in piece) break
        if (piece.stream !== 'stdout' || !('text' in piece)) continue
        buffered += piece.text
        const lines = buffered.split('\n')
        buffered = lines.pop()!
        for (const line of lines) {
          const answer = JSON.parse(line) as BridgeAnswer
          opened.waiting.get(answer.id!)?.(answer)
        }
      }
    } catch { /* tiến trình mất: báo cho các lượt đang chờ ở dưới */ }
    if (bridge === opened) bridge = null
    for (const answer of opened.waiting.values()) answer({ error: 'SERVER_EXIT' })
  })()
  return opened
}

async function askBridge($: EngineInterface, request: Record<string, unknown>): Promise<BridgeAnswer> {
  if (!bridge) openingBridge ??= openBridge($).finally(() => { openingBridge = null })
  const target = bridge ?? (await openingBridge!)
  const id = ++nextRequestId
  return new Promise(resolve => {
    target.waiting.set(id, answer => { target.waiting.delete(id); resolve(answer) })
    $.process.send({ token: target.token, text: JSON.stringify({ id, ...request }) + '\n' })
      .catch(() => { target.waiting.delete(id); resolve({ error: 'SERVER_EXIT' }) })
  })
}

async function inspect($: EngineInterface, view: FileView, token: Token, line: number): Promise<void> {
  const symbol: SymbolInfo = { name: token.text, line, column: token.column, status: 'loading', isListingReferences: false }
  view.symbol = symbol
  $.ui.invalidate('ui.render')
  let answer: BridgeAnswer
  try {
    answer = await askBridge($, { file: view.path, text: view.text, line, column: token.column })
  } catch {
    answer = { error: 'SERVER_EXIT' }
  }
  if (view.symbol !== symbol) return
  Object.assign(symbol, answer, { status: answer.error ? 'failed' : 'ready' })
  $.ui.invalidate('ui.render')
}

/** Dòng khai báo thật, không phải dòng `module.exports` hay `import` chỉ nhắc lại tên. */
function mainDefinition(view: FileView, symbol: SymbolInfo): Place | undefined {
  const places = symbol.definitions ?? []
  const isDeclaration = (place: Place) => /\b(function|class|const|let|var|interface|type|enum)\b/.test(place.text) && !/^(import|export \{|module\.exports)/.test(place.text)
  return places.find(isDeclaration) ?? places.find(place => place.file !== view.path) ?? places[0]
}

const LSP_ERRORS: Record<string, string> = {
  NO_TSC: 'TypeScript 7 or later is required. Run: npm install -g typescript',
  TIMEOUT: 'The request timed out. Click the symbol to try again.',
}

// ---- Vẽ câu trả lời

function drawPiece($: EngineInterface, piece: Piece, key: string, elements: any): RenderElement {
  const { Text, Button, Link } = elements
  const style = { bold: piece.bold, italic: piece.italic, strikethrough: piece.strike }
  if (piece.file) {
    const file = piece.file
    return <Button key={key} plain onPress={() => openLink($, file)}><Text {...style} color="suggestion" underline>{piece.text}</Text></Button>
  }
  if (piece.url) return piece.text === piece.url ? <Link href={piece.url} /> : <Link href={piece.url} label={piece.text} />
  return <Text {...style} {...(piece.code ? { color: 'suggestion' } : {})}>{piece.text}</Text>
}

function drawLine($: EngineInterface, line: Line, key: string, elements: any): RenderElement {
  const { Box, Text } = elements
  return (
    <Box flexDirection="row" paddingLeft={line.indent}>
      {line.isQuote && <Box flexShrink={0}><Text dimColor>▎ </Text></Box>}
      {line.marker && <Box flexShrink={0}><Text>{line.marker}</Text></Box>}
      <Box flexDirection="row" flexWrap="wrap" flexGrow={1} flexShrink={1}>
        {line.words.map((word, wordIndex) => (
          <Box flexDirection="row">
            {word.map((piece, index) => drawPiece($, piece, `${key}-${wordIndex}-${index}`, elements))}
            {wordIndex < line.words.length - 1 && <Text> </Text>}
          </Box>
        ))}
      </Box>
    </Box>
  )
}

function drawBlock($: EngineInterface, block: Block, key: string, elements: any): RenderElement {
  const { Box, Text, Markdown } = elements
  return (
    <Box flexDirection="column" marginTop={block.hasGap ? 1 : 0}>
      {block.kind === 'lines' ? block.lines.map((line, index) => drawLine($, line, `${key}-${index}`, elements)) : <Markdown text={block.text} />}
      {block.kind === 'table' && (
        <Box flexDirection="row" flexWrap="wrap">
          <Text dimColor>Files in table: </Text>
          {block.files.map((file, index) => (
            <Box flexDirection="row">
              {drawPiece($, { text: file.line ? `${file.name}:${file.line}` : file.name, file }, `${key}-tep-${index}`, elements)}
              <Text>{'  '}</Text>
            </Box>
          ))}
        </Box>
      )}
    </Box>
  )
}

// ---- Vẽ khung xem

type Elements = ReturnType<EngineInterface['ui']['resolve']>

function countReferences(count: number): string {
  return count === 1 ? '1 reference' : `${count} references`
}

function referenceLabel(view: FileView, place: Place): string {
  const where = place.file === view.path ? `line ${place.line}` : `${briefPath(place.file)}:${place.line}`
  const room = (view.laidOut?.columns ?? 60) - where.length - 4
  return room > 10 && place.text ? `${where}  ${place.text.length > room ? place.text.slice(0, room - 1) + '…' : place.text}` : where
}

function drawSymbol($: EngineInterface, view: FileView, symbol: SymbolInfo, elements: any): RenderElement {
  const { Box, Text, Button, Code } = elements
  const jump = (place: Place) => () => openFile($, { path: place.file, line: place.line })
  const signature = /```\w*\n([\s\S]*?)\n?```/.exec(symbol.hover ?? '')?.[1]?.replace(/^\(alias\) (\((property|method)\) )?/, '').split('\n').slice(0, 6).join('\n')
  const notes = (symbol.hover ?? '').replace(/```[\s\S]*?```/g, '').trim().split('\n').filter(Boolean).slice(0, 4).join('\n')
  const definition = symbol.status === 'ready' ? mainDefinition(view, symbol) : undefined
  const isHere = definition && definition.file === view.path && definition.line === symbol.line
  const references = symbol.references ?? []
  return (
    <Box flexDirection="column" flexShrink={0} borderStyle="round" borderColor="promptBorder" paddingX={1}>
      <Box flexDirection="row" justifyContent="space-between">
        <Text bold>{symbol.name}</Text>
        <Button key="dong-tra-cuu" plain dimColor onPress={() => { view.symbol = undefined; $.ui.invalidate('ui.render') }}>Close</Button>
      </Box>
      {symbol.status === 'loading' && <Text dimColor>Loading...</Text>}
      {symbol.status === 'failed' && <Text color="warning">{LSP_ERRORS[symbol.error ?? ''] ?? 'No information available. Click the symbol to try again.'}</Text>}
      {signature && <Code source={signature} language="typescript" />}
      {notes && <Text dimColor>{notes}</Text>}
      {symbol.status === 'ready' && !signature && !definition && references.length === 0 && <Text dimColor>No information available.</Text>}
      {isHere && <Text dimColor>This is the definition.</Text>}
      {definition && !isHere && (
        <Button key="dinh-nghia" plain onPress={jump(definition)}><Text color="suggestion" underline>{`Go to Definition: ${briefPath(definition.file)}:${definition.line}`}</Text></Button>
      )}
      {references.length > 0 && (
        <Button key="noi-dung" plain onPress={() => { symbol.isListingReferences = !symbol.isListingReferences; $.ui.invalidate('ui.render') }}>
          <Text color="suggestion" underline>{`${countReferences(references.length)}${symbol.isWithoutTests ? ' (tests excluded)' : ''} ${symbol.isListingReferences ? '▴' : '▾'}`}</Text>
        </Button>
      )}
      {symbol.isListingReferences && references.slice(0, 12).map((place, index) => (
        <Button key={`noi-dung-${index}`} plain onPress={jump(place)}>
          {referenceLabel(view, place)}
        </Button>
      ))}
      {symbol.isListingReferences && references.length > 12 && (
        <Button key="tat-ca-noi-dung" plain onPress={() => show($, { kind: 'pick', name: symbol.name, candidates: references.slice(0, MAX_LISTED_REFERENCES).map(place => `${place.file}:${place.line}`) })}>
          <Text color="suggestion" underline>{`Show all ${countReferences(references.length)}`}</Text>
        </Button>
      )}
    </Box>
  )
}

function drawRow($: EngineInterface, view: FileView, row: Row, gutterWidth: number, canInspect: boolean, elements: any): RenderElement {
  const { Box, Text, Button } = elements
  const isTarget = row.line === view.targetLine
  const background = isTarget ? { backgroundColor: TARGET_LINE_BACKGROUND } : {}
  const symbol = view.symbol
  return (
    <Box key={`hang-${row.line}-${row.isFirst ? 0 : row.tokens[0]?.column ?? 1}`} flexDirection="row" height={1} flexShrink={0} {...background}>
      <Text dimColor={!isTarget}>{(row.isFirst ? String(row.line) : '').padStart(gutterWidth) + ' '}</Text>
      {row.tokens.map(token => {
        if (token.kind === 'name' && canInspect) {
          const isChosen = symbol?.line === row.line && symbol.column === token.column
          return (
            <Button key={`ten-${row.line}-${token.column}`} plain onPress={() => inspect($, view, token, row.line)}>
              <Text underline={isChosen} bold={isChosen}>{token.text}</Text>
            </Button>
          )
        }
        return token.kind === 'plain' || token.kind === 'name' ? <Text>{token.text}</Text> : <Text color={COLORS[token.kind]}>{token.text}</Text>
      })}
    </Box>
  )
}

function rowsOf(view: FileView, columns: number): Row[] {
  if (view.laidOut?.columns !== columns || view.laidOut.isRevealed !== view.isRevealed) {
    const text = view.isRevealed ? view.text : maskSecrets(view.path, view.text).text
    view.laidOut = { columns, isRevealed: view.isRevealed, rows: layOut(tokenize(view.path, text), columns) }
    if (view.targetLine && view.pendingRow === undefined && view.offset === 0) {
      view.pendingRow = Math.max(0, view.laidOut.rows.findIndex(row => row.line === view.targetLine) - 8)
    }
  }
  return view.laidOut.rows
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await prepare($)
    void indexFiles($)
    // Mod vừa nạp lại thì khung đang mở không còn nội dung để vẽ
    if (history.length === 0) void $.ui.close({ id: PANE }).catch(() => {})
    return next(e)
  })

  on('tool.call', async ($, e, next) => {
    const result = await next(e)
    const path = (e as { file_path?: unknown }).file_path
    if (typeof path === 'string' && path.startsWith('/')) {
      const known = recentPaths.indexOf(path)
      if (known >= 0) recentPaths.splice(known, 1)
      recentPaths.unshift(path)
      recentPaths.length = Math.min(recentPaths.length, 100)
      if (bridge && e.tool !== 'Read') await $.process.send({ token: bridge.token, text: JSON.stringify({ changed: [path] }) + '\n' }).catch(() => {})
    }
    return result
  })

  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    const { text, isFirstOfReply, isSummary } = e.props
    if (e.surface !== 'terminal') return next(e)
    await prepare($)
    let blocks = readReplies.get(text)
    if (blocks === undefined) {
      blocks = await readReply(text, name => findFiles($, name))
      readReplies.set(text, blocks)
      if (readReplies.size > 300) readReplies.delete(readReplies.keys().next().value!)
    }
    if (!blocks) return next(e)
    const elements: any = $.ui.resolve(e)
    const { Box, Text } = elements
    return (
      <Box flexDirection="row">
        <Box width={2} flexShrink={0}><Text>{isFirstOfReply ? '●' : ' '}</Text></Box>
        <Box flexGrow={1} flexShrink={1} flexDirection="column">
          {blocks.map((block, index) => drawBlock($, block, `khoi-${index}`, elements))}
          {isSummary && <Text dimColor>· summary</Text>}
        </Box>
      </Box>
    )
  })

  on('ui.scroll', { requestId: PANE }, async ($, e, next) => {
    const view = history.at(-1)
    if (e.origin.kind !== 'plugin' && view?.kind === 'file') view.pendingRow = undefined
    return next(e)
  })

  on('ui.close', { id: PANE }, async ($, e, next) => {
    const closed = await next(e)
    history.length = 0
    return closed
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const elements: any = $.ui.resolve(e)
    const { Box, Text, Button } = elements
    const view = history.at(-1)
    if (!view) return <Box />
    const back = <Button key="quay-lai" plain dimColor onPress={() => goBack($)}>{history.length > 1 ? '← Back' : '← Close'}</Button>

    if (view.kind === 'pick') {
      return (
        <Box flexDirection="column">
          {back}
          <Text bold>{`${view.candidates.length} results for ${view.name}`}</Text>
          <Box overflowY="scroll" flexDirection="column">
            {view.candidates.map(candidate => {
              const [, path, line] = /^(.*?)(?::(\d+))?$/.exec(candidate)!
              return <Button key={candidate} plain onPress={() => openFile($, { path: path!, line: line ? Number(line) : view.line })}><Text color="suggestion" underline>{shortPath(candidate)}</Text></Button>
            })}
          </Box>
        </Box>
      )
    }

    const title = <Text bold wrap="truncate-start">{shortPath(view.path) + (view.targetLine ? `:${view.targetLine}` : '')}</Text>
    if (view.problem) return <Box flexDirection="column">{back}{title}<Text color="warning">{view.problem}</Text></Box>

    const gutterWidth = String(view.text.split('\n').length).length
    const rows = rowsOf(view, Math.max(20, e.props.bodyColumns - gutterWidth - 2))
    const { bodyRows } = e.props.scroll
    const { pendingRow } = view
    if (pendingRow === undefined) view.offset = e.props.scroll.offset
    else if (!view.anchor) {
      const anchor = `moc-${++nextAnchor}`
      view.anchor = anchor
      view.offset = pendingRow
      // Cuộn sau khi hình mới đã vẽ: gọi ngay thì tệp ngắn hơn bị kẹt ở cuối tệp
      $.clock.after(REDRAW_MS, () => { if (view.anchor === anchor) void $.ui.scroll({ in: PANE, to: { key: anchor }, block: 'start' }).catch(() => {}) })
    }
    const first = Math.max(0, view.offset - OVERSCAN_ROWS)
    const last = Math.min(rows.length, view.offset + bodyRows + OVERSCAN_ROWS)
    const canInspect = isCodeForLsp(view.path) && !view.hasSecrets
    return (
      <Box flexDirection="column">
        {back}
        {title}
        {view.hasSecrets && (
          <Box flexDirection="row" gap={1}>
            <Text color="warning">{view.isRevealed ? 'Secrets are visible.' : 'Secrets are hidden.'}</Text>
            <Button key="hien-khoa" plain dimColor onPress={() => { view.isRevealed = !view.isRevealed; $.ui.invalidate('ui.render') }}>{view.isRevealed ? 'Hide' : 'Show'}</Button>
          </Box>
        )}
        {view.symbol && drawSymbol($, view, view.symbol, elements)}
        <Box overflowY="scroll" flexDirection="column">
          {spacerHeights(first).map((height, index) => <Box key={`above-${index}`} height={height} flexShrink={0} />)}
          {rows.slice(first, last).map((row, index) => first + index === pendingRow
            ? <Box key={view.anchor!} flexShrink={0}>{drawRow($, view, row, gutterWidth, canInspect, elements)}</Box>
            : drawRow($, view, row, gutterWidth, canInspect, elements))}
          {spacerHeights(rows.length - last).map((height, index) => <Box key={`below-${index}`} height={height} flexShrink={0} />)}
        </Box>
      </Box>
    )
  })
}
