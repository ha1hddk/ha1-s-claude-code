import { expect, test } from 'claude-code/testing'

const LINE_COUNT = 25_000

test('bấm mở tệp dài hơn 10.000 dòng: khung vẽ được ở đầu, giữa và cuối tệp', async ($, on) => {
  on('session.cwd', () => ({ value: '/r' }))
  on('session.repo', () => ({ value: null }))
  on('env.get', () => ({ value: '/home/x' }))
  on('fs.stat', () => ({ value: { kind: 'file', size: 200_000, mtimeMs: 0 } }) as never)
  on('fs.read', () => ({ value: Array.from({ length: LINE_COUNT }, (_, index) => `dong${index + 1}`).join('\n') }) as never)
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.scroll', () => ({ value: undefined }) as never)

  const message = await $.ui.mount({
    plugin: 'file-viewer', component: 'AssistantMessage', surface: 'terminal',
    props: { text: 'Xem `/r/big.js`.', isFirstOfReply: true, isSummary: false },
  } as never)
  const link = await message.find({ type: 'Button', text: /big\.js/ })
  await message.press({ key: link!.key! })

  for (const offset of [0, 12_000, LINE_COUNT - 20]) {
    const pane = await $.ui.mount({
      plugin: 'file-viewer', component: 'Pane', requestId: 'file-viewer', surface: 'terminal',
      props: { title: 'File', isFocused: true, bodyColumns: 80, placement: 'dock', scroll: { offset, bodyRows: 20 }, view: {} },
    } as never)
    expect(await pane.find({ type: 'Button', text: new RegExp(`^dong${offset + 1}$`) })).toBeTruthy()
    await pane.unmount()
  }
})
