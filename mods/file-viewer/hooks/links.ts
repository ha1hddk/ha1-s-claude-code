// Tìm tên tệp trong câu trả lời và tách câu trả lời thành khối: khối có tệp thì mod tự vẽ để bấm được,
// khối còn lại giao cho Markdown của Claude Code. Không dùng liên kết của terminal: nơi không hỗ trợ (herdr)
// sẽ in nguyên `file:///…` ra màn hình.

export type FileTarget = { path: string; line?: number }
/** `candidates` nhiều hơn một: nhiều tệp trùng tên, để người dùng chọn. */
export type FileLink = { name: string; candidates: string[]; line?: number }
export type Resolve = (name: string) => Promise<string[]>

export type Style = { bold?: true; italic?: true; strike?: true; code?: true }
export type Piece = Style & { text: string; file?: FileLink; url?: string }
/** Các mảnh dính liền nhau, không được xuống dòng ở giữa (vd tên tệp và dấu phẩy theo sau). */
export type Word = Piece[]
export type Line = { indent: number; marker: string; isQuote: boolean; words: Word[] }
export type Block =
  | { kind: 'markdown'; text: string; hasGap: boolean }
  | { kind: 'lines'; lines: Line[]; hasGap: boolean }
  | { kind: 'table'; text: string; files: FileLink[]; hasGap: boolean }

const EXTENSIONS = 'jsx?|tsx?|mjs|cjs|mts|cts|json|jsonc|md|mdx|py|sh|bash|zsh|ya?ml|toml|css|scss|html|vue|svelte|go|rs|java|kt|rb|php|sql|txt|csv|conf|ini|xml|svg|lock|tmpl'
const NAMES_WITHOUT_EXTENSION = /^(Dockerfile|Makefile|LICENSE|Procfile|Jenkinsfile)$/
const LINE_SUFFIX = /(?::(\d+)(?:[-:]\d+)?|#L(\d+)(?:-L?\d+)?)$/
const PLAIN_NAME = new RegExp(`(?<![\\w/@.\\-:=~\\\\])((?:~?/)?(?:[\\w@.\\-]+/)*[\\w@.\\-]+\\.(?:${EXTENSIONS})(?::\\d+(?:-\\d+)?)?)(?![\\w/\\-]|\\.\\w)`, 'g')
const LIST_ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/
const FENCE = /^\s*(?:>\s*)*(`{3,}|~{3,})/

export function splitLine(name: string): FileTarget {
  const suffix = LINE_SUFFIX.exec(name)
  if (!suffix) return { path: name }
  return { path: name.slice(0, suffix.index), line: Number(suffix[1] ?? suffix[2]) }
}

function looksLikeFile(name: string): boolean {
  if (!name || name.length > 300 || /\s|:\/\/|[*{}<>|"'`$]/.test(name)) return false
  const { path } = splitLine(name)
  return path.includes('/') || /\.\w+$/.test(path) || path.startsWith('.') || NAMES_WITHOUT_EXTENSION.test(path)
}

async function toFile(name: string, resolve: Resolve): Promise<FileLink | undefined> {
  if (!looksLikeFile(name)) return undefined
  const { path, line } = splitLine(name)
  const candidates = await resolve(path)
  return candidates.length > 0 ? { name: path, candidates, line } : undefined
}

function decode(target: string): string {
  try { return decodeURIComponent(target.replace(/^file:\/\//, '')) } catch { return target }
}

/** Chữ thường: tách tên tệp viết trần. */
async function readPlain(text: string, style: Style, resolve: Resolve): Promise<Piece[]> {
  const pieces: Piece[] = []
  let end = 0
  for (const match of text.matchAll(PLAIN_NAME)) {
    const file = await toFile(match[1]!, resolve)
    if (!file) continue
    pieces.push({ ...style, text: text.slice(end, match.index) }, { ...style, text: match[1]!, file })
    end = match.index + match[0].length
  }
  pieces.push({ ...style, text: text.slice(end) })
  return pieces
}

/** Đọc định dạng trong dòng: mã, liên kết, đậm, nghiêng, gạch ngang. */
export async function readInline(text: string, resolve: Resolve, style: Style = {}): Promise<Piece[]> {
  const special = /\\([\\`*_{}[\]()#+\-.!~|>])|(`+)(?!`)(.+?)(?<!`)\2(?!`)|!?\[((?:[^[\]]|\[[^\]]*\])*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)|<(https?:\/\/[^\s>]+)>|(https?:\/\/[^\s<>)\]]*[^\s<>)\].,;:!?])|\*\*(?=\S)(.+?)(?<=\S)\*\*|(?<!\w)__(?=\S)(.+?)(?<=\S)__(?!\w)|~~(?=\S)(.+?)(?<=\S)~~|\*(?=[^\s*])(.+?)(?<=[^\s*])\*(?!\*)|(?<!\w)_(?=[^\s_])(.+?)(?<=[^\s_])_(?!\w)/g
  const pieces: Piece[] = []
  let end = 0
  for (const match of text.matchAll(special)) {
    pieces.push(...(await readPlain(text.slice(end, match.index), style, resolve)))
    end = match.index + match[0].length
    const [, escaped, , code, label, target, angleUrl, url, bold, boldUnderscore, strike, italic, italicUnderscore] = match
    if (escaped !== undefined) pieces.push({ ...style, text: escaped })
    else if (code !== undefined) pieces.push({ ...style, code: true, text: code.trim(), file: await toFile(code.trim(), resolve) })
    else if (target !== undefined) {
      const file = /^(https?:|mailto:|#)/.test(target) ? undefined : await toFile(decode(target), resolve)
      const plainLabel = label!.replace(/[`*]/g, '') || target
      pieces.push(file || !/^https?:/.test(target) ? { ...style, text: plainLabel, file } : { ...style, text: plainLabel, url: target })
    } else if (angleUrl ?? url) pieces.push({ ...style, text: (angleUrl ?? url)!, url: angleUrl ?? url })
    else if (bold ?? boldUnderscore) pieces.push(...(await readInline((bold ?? boldUnderscore)!, resolve, { ...style, bold: true })))
    else if (strike) pieces.push(...(await readInline(strike, resolve, { ...style, strike: true })))
    else pieces.push(...(await readInline((italic ?? italicUnderscore)!, resolve, { ...style, italic: true })))
  }
  pieces.push(...(await readPlain(text.slice(end), style, resolve)))
  return pieces.filter(piece => piece.text !== '')
}

export function toWords(pieces: Piece[]): Word[] {
  const words: Word[] = [[]]
  for (const piece of pieces) {
    if (piece.file) {
      words.at(-1)!.push(piece)
      continue
    }
    piece.text.split(/\s+/).forEach((text, index) => {
      if (index > 0) words.push([])
      if (text) words.at(-1)!.push({ ...piece, text })
    })
  }
  return words.filter(word => word.length > 0)
}

async function readLine(row: string, resolve: Resolve): Promise<{ line: Line; files: FileLink[] }> {
  let rest = row
  const isQuote = /^\s*>/.test(rest)
  if (isQuote) rest = rest.replace(/^\s*(>\s?)+/, '')
  const heading = /^\s{0,3}#{1,6}\s+(.*?)\s*#*$/.exec(rest)
  const item = heading ? null : LIST_ITEM.exec(rest)
  const pieces = await readInline(heading?.[1] ?? item?.[3] ?? rest.trim(), resolve, heading ? { bold: true } : {})
  return {
    line: { indent: (item?.[1] ?? /^\s*/.exec(rest)![0]).replace(/\t/g, '  ').length, marker: item ? `${/\d/.test(item[2]!) ? item[2] : '-'} ` : '', isQuote, words: toWords(pieces) },
    files: pieces.flatMap(piece => piece.file ?? []),
  }
}

/** Gom dòng thành khối: khối mã, bảng, danh sách, đoạn văn. Dòng trống ngăn khối, trừ giữa hai mục danh sách. */
function splitBlocks(text: string): { rows: string[]; kind: 'code' | 'table' | 'text'; hasGap: boolean }[] {
  const blocks: { rows: string[]; kind: 'code' | 'table' | 'text'; hasGap: boolean }[] = []
  let fence: string | null = null
  let hasGap = false
  for (const row of text.split('\n')) {
    const current = blocks.at(-1)
    const mark = FENCE.exec(row)?.[1]
    if (fence) {
      current!.rows.push(row)
      if (mark && mark[0] === fence[0] && mark.length >= fence.length && !row.trim().slice(mark.length).trim()) fence = null
      continue
    }
    if (!row.trim()) {
      hasGap = blocks.length > 0
      continue
    }
    const kind = mark ? 'code' : /^\s*\|.*\|/.test(row) ? 'table' : 'text'
    if (mark) fence = mark
    if (current && !hasGap && !mark && current.kind === kind) current.rows.push(row)
    else blocks.push({ rows: [row], kind, hasGap })
    hasGap = false
  }
  return blocks
}

/** `null`: câu trả lời không nhắc tệp nào, để Claude Code tự vẽ. */
export async function readReply(text: string, resolve: Resolve): Promise<Block[] | null> {
  const blocks: Block[] = []
  let hasFiles = false
  for (const { rows, kind, hasGap } of splitBlocks(text)) {
    const source = rows.join('\n')
    const read = kind === 'code' ? [] : await Promise.all(rows.map(row => readLine(row, resolve)))
    const files = read.flatMap(row => row.files)
    if (files.length > 0) hasFiles = true
    // Mục danh sách thụt vào mà đứng một mình thì Markdown hiểu nhầm là khối mã
    const isNestedItem = /^\s+([-*+]|\d+[.)])\s/.test(source)
    if (kind === 'table' && files.length > 0) {
      blocks.push({ kind: 'table', text: source, hasGap, files: files.filter((file, index) => files.findIndex(other => other.name === file.name && other.line === file.line) === index) })
    } else if (kind === 'text' && (files.length > 0 || isNestedItem)) {
      blocks.push({ kind: 'lines', lines: read.map(row => row.line), hasGap })
    } else {
      const previous = blocks.at(-1)
      if (previous?.kind === 'markdown') previous.text += (hasGap ? '\n\n' : '\n') + source
      else blocks.push({ kind: 'markdown', text: source, hasGap })
    }
  }
  return hasFiles ? blocks : null
}
