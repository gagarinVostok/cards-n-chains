import { syntheticBank } from './test-fixtures'
import { readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { bundledCards, cardFromBytes, libraryCards, mergeLibrary } from './cards'

describe('bundled card library', () => {
  it('finds every local SysEx dump regardless of extension case', () => {
    const files = readdirSync(new URL('../assets/cards/', import.meta.url))
    expect(libraryCards).toHaveLength(files.filter((file) => /\.syx$/i.test(file)).length)
  })

  it.each([
    ['11- A2 Distor Chain Group.syx', 'DISTORCHAINS.SYX'],
    ['12- Korg A2 Natural Chains.syx', 'NATURALCHAINS.SYX'],
    ['13 - A3 Patchbook for a2.syx', 'A3PATCHBOOK.SYX'],
    ['15 -Noi5e Maker Patches 260604.syx', 'NOI5E.SYX'],
    ['16 - A3 Music Store demo for A2.syx', 'STOREDEMO.SYX'],
    ['My live set.SyX', 'My live set.SyX'],
  ])('recognises %s without changing its URL', (name, file) => {
    expect(bundledCards({ ['/assets/cards/' + name]: '/original' })).toEqual([{ file, url: '/original' }])
  })

  it('keeps both files when a canonical name is already in use', () => {
    const files = { '1 -Guitar SPC01.syx': '/first', 'GUIT1.SYX': '/second' }
    expect(bundledCards(files)).toEqual(expect.arrayContaining([
      { file: '1 -Guitar SPC01.syx', url: '/first' },
      { file: 'GUIT1.SYX', url: '/second' },
    ]))
  })
})

it('retains a distinct browser copy if a card later appears in the build', () => {
  const original = cardFromBytes('GUIT1.SYX', syntheticBank().bytes.slice().buffer, 'bundled')
  const browser = cardFromBytes('GUIT1.SYX', syntheticBank(2).bytes.slice().buffer, 'browser')
  const cards = mergeLibrary([original], [browser])
  expect(cards).toHaveLength(2)
  expect(cards.find((card) => card.source === 'browser')).toMatchObject({ file: 'GUIT1_2.SYX', storedFile: 'GUIT1.SYX' })
  expect(mergeLibrary([original], [{ ...browser, bank: original.bank }])).toEqual([original])
})
