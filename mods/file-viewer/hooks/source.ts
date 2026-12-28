// Che khoá bí mật, tô màu và xếp mã nguồn thành từng hàng vừa bề ngang khung.

export type TokenKind = 'plain' | 'name' | 'keyword' | 'string' | 'number' | 'comment' | 'property'
/** `column`: vị trí trong dòng gốc (UTF-16), để hỏi LSP. */
export type Token = { kind: TokenKind; text: string; column: number }
export type Row = { line: number; isFirst: boolean; tokens: Token[] }

const SECRET_FILE = /(^|\/)(\.env(\..+)?|.*service-?account.*\.json|.*credentials.*|.*\.(pem|key|p12|pfx)|id_(rsa|ed25519|ecdsa)|\.npmrc|\.netrc)$/i
const SAFE_ENV_FILE = /\.env\.(example|sample|template)$/i
const SECRET_NAME = /pass(word|wd)?|secret|token|private|api_?key|access_?key|credential|_key$|_uri$|_url$|dsn/i
const MASK = '••••••••'

/** Tệp chứa khoá thì che giá trị; tệp khác chỉ che khối khoá riêng. */
export function maskSecrets(path: string, text: string): { text: string; hasSecrets: boolean } {
  let masked = text.replace(/(-----BEGIN [A-Z ]*PRIVATE KEY-----)([\s\S]*?)(-----END [A-Z ]*PRIVATE KEY-----)/g,
    (_, begin: string, body: string, end: string) => begin + body.replace(/[^\n]+/g, MASK) + end)
  if (SECRET_FILE.test(path) && !SAFE_ENV_FILE.test(path)) {
    if (/\.json$/i.test(path)) {
      masked = masked.replace(/("([^"]+)"\s*:\s*)"((?:[^"\\]|\\.)*)"/g, (whole, head: string, name: string) =>
        /private_key|secret|token$|password|client_id|client_email/i.test(name) && !/_uri$/.test(name) ? `${head}"${MASK}"` : whole)
    } else if (/\.env|\.npmrc|\.netrc|credentials/i.test(path)) {
      masked = masked.replace(/^(\s*(?:export\s+)?([\w./:@-]+)\s*=\s*)(\S.*)$/gm, (whole, head: string, name: string) =>
        SECRET_NAME.test(name) || !/^(true|false|\d+|[a-z]+)$/i.test(whole.slice(head.length).trim()) ? head + MASK : whole)
    } else {
      masked = masked.replace(/^(?!-----).+$/gm, MASK)
    }
  }
  return { text: masked, hasSecrets: masked !== text }
}

/** Vài ký tự điều khiển lạc trong mã nguồn không làm tệp thành nhị phân; tệp nhị phân thì chúng chiếm tỉ lệ lớn. */
export function isBinary(text: string): boolean {
  const start = text.slice(0, 8000)
  const strange = start.match(/[\u0000-\u0008\u000e-\u001a\u001c-\u001f\ufffd]/g)?.length ?? 0
  return strange > start.length * 0.02
}

const KEYWORDS: Record<string, string> = {
  js: 'abstract any as async await break case catch class const continue default delete do else enum export extends false finally for from function get if implements import in instanceof interface keyof let new null number of package private protected public readonly return satisfies set static string boolean super switch this throw true try type typeof undefined unknown var void while yield',
  py: 'and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield self',
  sh: 'case do done elif else esac export fi for function if in local return set then until while',
  data: 'true false null',
}
type Syntax = { keywords: Set<string>; comment: RegExp | null; hasBlockComment: boolean; quotes: string }

export function isCodeForLsp(path: string): boolean {
  return /\.(m|c)?(j|t)sx?$/.test(path)
}

function syntaxOf(path: string): Syntax | null {
  const of = (key: string, comment: RegExp | null, hasBlockComment: boolean, quotes: string): Syntax =>
    ({ keywords: new Set(KEYWORDS[key]!.split(' ')), comment, hasBlockComment, quotes })
  if (isCodeForLsp(path) || /\.(vue|svelte|java|kt|go|rs|php)$/.test(path)) return of('js', /\/\//y, true, '"\'`')
  if (/\.py$/.test(path)) return of('py', /#/y, false, '"\'')
  if (/\.(sh|bash|zsh|conf|ini|toml|ya?ml)$|(^|\/)(\.env[^/]*|Dockerfile|Makefile)$/.test(path)) return of('sh', /#/y, false, '"\'')
  if (/\.jsonc?$/.test(path)) return of('data', /\/\//y, true, '"')
  if (/\.s?css$/.test(path)) return of('data', null, true, '"\'')
  return null
}

export function tokenize(path: string, text: string): Token[][] {
  const syntax = syntaxOf(path)
  // Khối còn mở từ dòng trước: chú thích /* hoặc chuỗi `
  let open: '*/' | '`' | null = null
  return text.split('\n').map(rawLine => {
    const line = rawLine.replace(/\r$/, '')
    const tokens: Token[] = []
    const push = (kind: TokenKind, start: number, end: number) => {
      if (end > start) tokens.push({ kind, text: line.slice(start, end), column: start })
    }
    if (!syntax) {
      const kind = /\.mdx?$/.test(path) && /^#{1,6} /.test(line) ? 'keyword' : 'plain'
      push(kind, 0, line.length)
      return tokens
    }
    let at = 0
    while (at < line.length) {
      if (open) {
        const end = open === '*/' ? line.indexOf('*/', at) : closingQuote(line, at, '`')
        const stop = end < 0 ? line.length : end + open.length
        push(open === '`' ? 'string' : 'comment', at, stop)
        if (end >= 0) open = null
        at = stop
        continue
      }
      const char = line[at]!
      if (syntax.comment) {
        syntax.comment.lastIndex = at
        if (syntax.comment.test(line) && (char !== '#' || at === 0 || /\s/.test(line[at - 1]!))) {
          push('comment', at, line.length)
          break
        }
      }
      if (syntax.hasBlockComment && line.startsWith('/*', at)) {
        push('comment', at, at + 2)
        at += 2
        open = '*/'
        continue
      }
      if (syntax.quotes.includes(char)) {
        const end = closingQuote(line, at + 1, char)
        const stop = end < 0 ? line.length : end + 1
        const isKey = /^\s*:/.test(line.slice(stop)) && /\.jsonc?$/.test(path)
        push(isKey ? 'property' : 'string', at, stop)
        if (end < 0 && char === '`') open = '`'
        at = stop
        continue
      }
      const word = /^[\p{L}_$][\p{L}\p{N}_$]*/u.exec(line.slice(at))?.[0]
      if (word) {
        push(syntax.keywords.has(word) && line[at - 1] !== '.' ? 'keyword' : 'name', at, at + word.length)
        at += word.length
        continue
      }
      const number = /^\d[\w.]*/.exec(line.slice(at))?.[0]
      if (number) {
        push('number', at, at + number.length)
        at += number.length
        continue
      }
      const other = /^[^\p{L}\p{N}_$"'`/#]+/u.exec(line.slice(at))?.[0] ?? char
      push('plain', at, at + other.length)
      at += other.length
    }
    return tokens
  })
}

function closingQuote(line: string, from: number, quote: string): number {
  for (let at = from; at < line.length; at++) {
    if (line[at] === '\\') at++
    else if (line[at] === quote) return at
  }
  return -1
}

function cellWidth(char: string): number {
  const code = char.codePointAt(0)!
  if (code >= 0x300 && code <= 0x36f) return 0
  if (code < 0x1100) return 1
  return /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60]|\p{Emoji_Presentation}/u.test(char) ? 2 : 1
}

/** Claude Code từ chối `Box` cao quá 10.000 dòng, nên chỗ trống của tệp dài chia thành nhiều khối. */
const MAX_BOX_ROWS = 10_000

export function spacerHeights(rowCount: number): number[] {
  const heights: number[] = []
  for (let left = rowCount; left > 0; left -= MAX_BOX_ROWS) heights.push(Math.min(left, MAX_BOX_ROWS))
  return heights
}

/** Dòng dài thì xuống hàng, giữ nguyên `column` gốc của từng mảnh; tab vẽ thành 2 dấu cách. */
export function layOut(lines: Token[][], columns: number): Row[] {
  const rows: Row[] = []
  lines.forEach((tokens, index) => {
    let row: Row = { line: index + 1, isFirst: true, tokens: [] }
    let used = 0
    for (const token of tokens) {
      const pieces = token.kind === 'name' ? [token.text] : [...token.text]
      let piece: Token = { ...token, text: '' }
      let column = token.column
      for (const part of pieces) {
        const drawn = part === '\t' ? '  ' : part.replace(/[\u0000-\u001f\u007f]/g, '·')
        const width = [...drawn].reduce((sum, char) => sum + cellWidth(char), 0)
        if (used + width > columns && used > 0) {
          if (piece.text) row.tokens.push(piece)
          rows.push(row)
          row = { line: index + 1, isFirst: false, tokens: [] }
          used = 0
          piece = { ...token, text: '', column }
        }
        piece.text += drawn
        used += width
        column += part.length
      }
      if (piece.text) row.tokens.push(piece)
    }
    rows.push(row)
  })
  return rows
}
