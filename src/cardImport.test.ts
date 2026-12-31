import { describe, expect, it, vi } from 'vitest'
import { serializeA2AllDump } from './a2sysex'
import { libraryFileName, planCardImport, readCardFiles, selectCardFiles } from './cardImport'
import { syntheticBank } from './test-fixtures'

const dump = () => serializeA2AllDump(syntheticBank())

describe('libraryFileName', () => {
  it('maps the korgaseries.info collection to the library names', () => {
    expect(libraryFileName('1 -Guitar SPC01.syx')).toBe('GUIT1.SYX')
    expect(libraryFileName('Korg_A2_Complete_files/2-Studio SPC02.syx')).toBe('STUDIO.SYX')
    expect(libraryFileName('15 -Noi5e Maker Patches 260604.syx')).toBe('NOI5E.SYX')
    expect(libraryFileName('12- Korg A2 Natural Chains.syx')).toBe('NATURALCHAINS.SYX')
    expect(libraryFileName('guit2.syx')).toBe('GUIT2.SYX')
  })

  it('keeps unknown dumps under their own (sanitised) name', () => {
    expect(libraryFileName('My live set.syx')).toBe('MY_LIVE_SET.SYX')
  })
})

describe('selectCardFiles', () => {
  it('keeps full A2 dumps and skips everything else', () => {
    const result = selectCardFiles([
      { name: '1 -Guitar SPC01.syx', bytes: dump() },
      { name: 'notes.txt', bytes: dump() },
      { name: 'short.syx', bytes: new Uint8Array(100) },
      { name: 'broken.syx', bytes: dump().fill(0) },
    ])
    expect(result.cards.map((c) => c.file)).toEqual(['GUIT1.SYX'])
    expect(result.skipped).toEqual(['notes.txt', 'short.syx', 'broken.syx'])
  })

  it('imports a card once even if it appears twice', () => {
    expect(selectCardFiles([{ name: 'GUIT1.SYX', bytes: dump() }, { name: '1 -Guitar SPC01.syx', bytes: dump() }]).cards).toHaveLength(1)
  })
})

describe('import conflicts', () => {
  const file = 'LIVE_SET.SYX'
  const first = { file, bytes: dump() }
  const second = { file, bytes: syntheticBank(2).bytes }

  it('keeps both valid files even when their names normalise to the same key', async () => {
    const batch = selectCardFiles([{ name: 'Live Set.syx', bytes: first.bytes }, { name: 'Live_Set.syx', bytes: second.bytes }])
    const plan = await planCardImport(batch.cards, [], [], async () => 'both')
    expect(plan.map((item) => item.file)).toEqual([file, 'LIVE_SET_2.SYX'])
    expect(plan[1].bytes).toBe(second.bytes)
  })

  it('does not overwrite a stored or pending numbered copy', async () => {
    const pending = { file: 'LIVE_SET_3.SYX', bytes: dump() }
    const plan = await planCardImport([second, pending], [first, { ...first, file: 'LIVE_SET_2.SYX' }], [], async () => 'both')
    expect(plan.map((item) => item.file)).toEqual(['LIVE_SET_4.SYX', 'LIVE_SET_3.SYX'])
  })

  it('ignores identical dumps and honours skip and explicit replace', async () => {
    const duplicate = { file, bytes: first.bytes.slice() }
    expect(await planCardImport([duplicate], [first], [], async () => { throw new Error('unexpected prompt') })).toEqual([])
    expect(await planCardImport([second], [first], [], async () => 'skip')).toEqual([])
    const [write] = await planCardImport([second], [first], [], async () => 'replace')
    expect(write.previous).toBe(first.bytes)
    expect(write.bytes).toBe(second.bytes)
  })

  it('never replaces a bundled card', async () => {
    expect(await planCardImport([second], [], [first], async (conflict) => {
      expect(conflict.readOnly).toBe(true)
      return 'replace'
    })).toEqual([])
  })

  it('filters folders before reading and still imports valid files after a read error', async () => {
    const bad = new File([dump()], 'bad.syx')
    const text = new File([dump()], 'other.txt')
    const short = new File([], 'empty.syx')
    const readText = vi.spyOn(text, 'arrayBuffer')
    const readShort = vi.spyOn(short, 'arrayBuffer')
    vi.spyOn(bad, 'arrayBuffer').mockRejectedValue(new Error('unreadable'))
    const batch = await readCardFiles([text, short, bad, new File([dump()], 'good.SYX')])
    expect(readText).not.toHaveBeenCalled()
    expect(readShort).not.toHaveBeenCalled()
    expect(batch.cards.map((card) => card.file)).toEqual(['GOOD.SYX'])
    expect(batch.skipped).toEqual(['other.txt', 'empty.syx', 'bad.syx'])
  })
})
