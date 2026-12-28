import { expect, test } from 'claude-code/testing'

import { readReply } from './links'
import type { Block, FileLink } from './links'
import { isBinary, layOut, maskSecrets, spacerHeights, tokenize } from './source'

const files: Record<string, string[]> = {
  'userService.js': ['/r/a/userService.js'],
  'docs/x/notes.md': ['/r/docs/x/notes.md'],
  'index.js': ['/r/a/index.js', '/r/b/index.js'],
  'core.ts': ['/r/core.ts'],
}
const resolve = async (name: string) => files[name] ?? []

const filesOf = (blocks: Block[] | null): FileLink[] => (blocks ?? []).flatMap(block =>
  block.kind === 'table' ? block.files : block.kind === 'lines' ? block.lines.flatMap(line => line.words.flat().flatMap(piece => piece.file ?? [])) : [])

test('chỉ nhận tệp có thật, bỏ qua tên nhánh, mã commit, URL và khối mã', async () => {
  const blocks = await readReply('Xem `userService.js:397`, `docs/x/notes.md`, `develop`, `fix/some-branch`, `a1b2c3d4e`, **core.ts** và https://x.vn/core.ts\n```\nuserService.js\n```', resolve)
  expect(filesOf(blocks).map(file => file.candidates[0])).toEqual(['/r/a/userService.js', '/r/docs/x/notes.md', '/r/core.ts'])
  expect(filesOf(blocks)[0]!.line).toBe(397)
  expect(blocks!.at(-1)).toEqual({ kind: 'markdown', text: '```\nuserService.js\n```', hasGap: false })
  expect(await readReply('Nhánh `develop` và Node.js', resolve)).toBe(null)
})

test('không bao giờ in địa chỉ file:// ra câu trả lời', async () => {
  const blocks = await readReply('Xem [mô tả](core.ts#L7) và `userService.js`', resolve)
  expect(JSON.stringify(blocks).includes('file://')).toBe(false)
  expect(filesOf(blocks)[0]).toEqual({ name: 'core.ts', candidates: ['/r/core.ts'], line: 7 })
})

test('dấu câu dính liền tên tệp, định dạng và danh sách giữ nguyên', async () => {
  const blocks = await readReply('Kết quả:\n\n- **Sửa** `core.ts`, xong.\n  - mục con\n\nHết.', resolve)
  const [, list, end] = blocks! as [Block, Extract<Block, { kind: 'lines' }>, Block]
  expect(list.lines.map(line => [line.indent, line.marker])).toEqual([[0, '- '], [2, '- ']])
  expect(list.lines[0]!.words.map(word => word.map(piece => piece.text).join(''))).toEqual(['Sửa', 'core.ts,', 'xong.'])
  expect(list.lines[0]!.words[0]![0]!.bold).toBe(true)
  expect(end).toEqual({ kind: 'markdown', text: 'Hết.', hasGap: true })
})

test('nhiều tệp trùng tên thì giữ đủ để chọn; tệp trong bảng liệt kê dưới bảng', async () => {
  expect(filesOf(await readReply('`index.js`', resolve))[0]!.candidates.length).toBe(2)
  const table = await readReply('| Tệp | Lỗi |\n|---|---|\n| `core.ts` | a |\n| `core.ts` | b |', resolve)
  expect(filesOf(table).length).toBe(1)
})

test('che khoá trong tệp bí mật, không đụng giá trị thường', () => {
  expect(maskSecrets('/a/.env.dev', 'PORT=3000\nDB_PASSWORD=abc').text).toBe('PORT=3000\nDB_PASSWORD=••••••••')
  expect(maskSecrets('/a/x-serviceAccount.json', '{"private_key": "k", "type": "t"}').text).toBe('{"private_key": "••••••••", "type": "t"}')
  expect(maskSecrets('/a/config.js', "const password = 'x'").hasSecrets).toBe(false)
})

test('dòng dài xuống hàng vẫn giữ vị trí gốc để hỏi LSP, tab không làm lệch', () => {
  const rows = layOut(tokenize('a.js', '\tconst first = second'), 14)
  const second = rows.flatMap(row => row.tokens).find(token => token.text === 'second')
  expect(second!.column).toBe(15)
  expect(rows.length).toBe(2)
})

test('chỗ trống của tệp trên 10.000 dòng chia nhỏ, tổng không đổi', () => {
  expect(spacerHeights(0)).toEqual([])
  expect(spacerHeights(10_000)).toEqual([10_000])
  expect(spacerHeights(25_300)).toEqual([10_000, 10_000, 5_300])
})

test('mã nguồn lẫn một ký tự NUL vẫn xem được, tệp nhị phân thì không', () => {
  const source = 'const key = `${a}\0${b}`\n' + 'const x = 1\n'.repeat(50)
  expect(isBinary(source)).toBe(false)
  expect(layOut(tokenize('a.js', source), 60)[0]!.tokens.map(token => token.text).join('')).toBe('const key = `${a}·${b}`')
  expect(isBinary('\u0089PNG\r\n\u001a\n\0\0\0\rIHDR\0\0\u0002\ufffd\ufffd')).toBe(true)
  expect(isBinary('')).toBe(false)
})
