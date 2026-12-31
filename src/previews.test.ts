import { describe, expect, it } from 'vitest'
import { setProgramName } from './a2sysex'
import type { LoadedCard } from './cards'
import { buildPreviewIndex, computePeaks, previewFor, soundKey } from './previews'
import { syntheticBank } from './test-fixtures'

const card = (file: string, seed: number): LoadedCard => ({ file, url: '', bank: syntheticBank(seed), externalChains: 0, source: 'browser' })

describe('audio previews', () => {
  it('ignores the name when identifying a patch sound', () => {
    const program = syntheticBank().programs[0]
    expect(soundKey(setProgramName(program, 'OTHER').raw)).toBe(soundKey(program.raw))
    const edited = program.raw.slice()
    edited[20] ^= 1
    expect(soundKey(edited)).not.toBe(soundKey(program.raw))
  })

  it('checks external chain data even when the program bytes match', () => {
    const a = card('FIRST.SYX', 1)
    const b = card('SECOND.SYX', 2)
    a.bank.programs[0].raw[0] = 0x81
    b.bank.programs[0] = a.bank.programs[0]
    const raw = a.bank.programs[0].raw
    const index = buildPreviewIndex([a, b], { 'FIRST/00': 'a', 'SECOND/00': 'b', 'FIRST/01': 'internal' })
    expect(previewFor(index, raw, a.bank.chainPacked.slice())).toBe('a')
    expect(previewFor(index, raw, b.bank.chainPacked)).toBe('b')
    expect(previewFor(index, raw, syntheticBank(3).chainPacked)).toBeUndefined()
    expect(previewFor(index, a.bank.programs[1].raw, b.bank.chainPacked)).toBe('internal')
  })

  it('indexes only the slots that have a file, by card folder and slot number', () => {
    const guit1 = card('GUIT1.SYX', 1)
    const index = buildPreviewIndex([guit1, card('NYC.SYX', 2)], { 'GUIT1/00': 'valves.m4a', 'GUIT1/42': 'other.m4a' })
    expect(index.size).toBe(2)
    expect(previewFor(index, guit1.bank.programs[0].raw, guit1.bank.chainPacked)).toBe('valves.m4a')
    expect(previewFor(index, guit1.bank.programs[1].raw, guit1.bank.chainPacked)).toBeUndefined()
  })
})

describe('computePeaks', () => {
  it('keeps the loudest sample of each bucket, scaled to the loudest bar', () => {
    const left = Float32Array.from([0.1, -0.5, 0.2, 0.25, 0, 0])
    const right = Float32Array.from([0, 0.1, -0.1, 0.1, 0.05, 0])
    const peaks = computePeaks([left, right], 3)
    expect(peaks).toHaveLength(3)
    ;[1, 0.5, 0.1].forEach((expected, i) => expect(peaks[i]).toBeCloseTo(expected, 5))
  })

  it('handles silence, uneven lengths and empty input', () => {
    expect(computePeaks([new Float32Array(10)], 4)).toEqual([0, 0, 0, 0])
    expect(computePeaks([Float32Array.from([1, 1, 1, 1, 1])], 2)).toHaveLength(2)
    expect(computePeaks([], 10)).toEqual([])
  })
})
