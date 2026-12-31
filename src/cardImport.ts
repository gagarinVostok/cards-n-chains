import { sameBytes } from './librarian'
import { A2_ALL_DUMP_BYTES, parseA2AllDump } from './a2sysex'

/**
 * Recognises the card dumps of "Korg A2 Complete files" (korgaseries.info) by file name and
 * gives them the names the library expects. Keep in sync with scripts/import-cards.mjs.
 */
const CARD_FILES: [string, RegExp][] = [
  ['GUIT1.SYX', /guitar\s*spc0?1|^guit1\.syx$/i],
  ['STUDIO.SYX', /studio\s*spc0?2|^studio\.syx$/i],
  ['GPURP.SYX', /gen\s*purpose|^gpurp\.syx$/i],
  ['GUIT2.SYX', /guitar\s*spc0?4|^guit2\.syx$/i],
  ['KEYBD.SYX', /keyboard\s*spc0?5|^keybd\.syx$/i],
  ['NYC.SYX', /nyc\s*spc0?6|^nyc\.syx$/i],
  ['NASHVI.SYX', /nashville|^nashvi\.syx$/i],
  ['SHOWE.SYX', /steve\s*howe\s*spc|^showe\.syx$/i],
  ['EASTON.SYX', /easton\s*spc|^easton\.syx$/i],
  ['GHERO.SYX', /guitar\s*heroes|^ghero\.syx$/i],
  ['INTERN.SYX', /^intern\.syx$/i],
  ['ORIGA3.SYX', /korga3patches|^origa3\.syx$/i],
  ['DISTORCHAINS.SYX', /distor\s*chain/i],
  ['NATURALCHAINS.SYX', /natural\s*chains/i],
  ['A3PATCHBOOK.SYX', /a3\s*patchbook\s*for\s*a2|^a3patchbook\.syx$/i],
  ['NOI5E.SYX', /noi5e\s*maker\s*patches|^noi5e\.syx$/i],
  ['STOREDEMO.SYX', /music\s*store\s*demo\s*for\s*a2|^storedemo\.syx$/i],
]

export function knownCardFile(base: string) {
  return CARD_FILES.find(([, pattern]) => pattern.test(base))?.[0]
}

/** Library name for an imported file: the known card name, or the file's own name in upper case. */
export function libraryFileName(fileName: string) {
  const base = fileName.split(/[\\/]/).pop() ?? fileName
  return knownCardFile(base) ?? base.replace(/\.syx$/i, '').replace(/[^\w.-]+/g, '_').toUpperCase() + '.SYX'
}

export type ImportedCard = { file: string; bytes: Uint8Array }
export type ImportResult = { cards: ImportedCard[]; skipped: string[] }

/** Keep different dumps with the same name until the user can resolve the conflict. */
export function selectCardFiles(files: { name: string; bytes: Uint8Array }[]): ImportResult {
  const cards: ImportedCard[] = []
  const skipped: string[] = []
  for (const { name, bytes } of files) {
    if (!/\.syx$/i.test(name) || bytes.length !== A2_ALL_DUMP_BYTES) {
      skipped.push(name)
      continue
    }
    try {
      parseA2AllDump(bytes.slice().buffer)
    } catch {
      skipped.push(name)
      continue
    }
    const file = libraryFileName(name)
    if (!cards.some((card) => card.file === file && sameBytes(card.bytes, bytes))) cards.push({ file, bytes })
  }
  return { cards, skipped }
}

/** Folder pickers include unrelated files. Inspect metadata before reading any bytes. */
export async function readCardFiles(files: File[]): Promise<ImportResult> {
  const read = []
  const skipped = []
  for (const file of files) {
    if (!/\.syx$/i.test(file.name) || file.size !== A2_ALL_DUMP_BYTES) {
      skipped.push(file.name)
      continue
    }
    try {
      read.push({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })
    } catch {
      skipped.push(file.name)
    }
  }
  const result = selectCardFiles(read)
  return { cards: result.cards, skipped: [...skipped, ...result.skipped] }
}

export function nextCardName(file: string, taken: (candidate: string) => boolean) {
  const base = file.replace(/\.syx$/i, '')
  for (let n = 2; ; n++) {
    const name = `${base}_${n}.SYX`
    if (!taken(name)) return name
  }
}

export type ConflictChoice = 'skip' | 'both' | 'replace'
export type ImportConflict = { file: string; alternative: string; readOnly: boolean }
export type CardWrite = ImportedCard & { previous?: Uint8Array }

/** Plan the entire batch before opening the write transaction. Bundled cards are read-only. */
export async function planCardImport(
  incoming: ImportedCard[],
  stored: ImportedCard[],
  bundled: ImportedCard[],
  choose: (conflict: ImportConflict) => Promise<ConflictChoice>,
) {
  const existing = new Map(stored.map((card) => [card.file, card.bytes]))
  const originals = new Map(bundled.map((card) => [card.file.toUpperCase(), card.bytes]))
  const writes = new Map<string, CardWrite>()
  const reserved = new Set(incoming.map((card) => card.file))
  const lookup = (file: string) => originals.get(file) ?? writes.get(file)?.bytes ?? existing.get(file)
  for (const card of incoming) {
    let { file } = card
    const current = lookup(file)
    if (current) {
      if (sameBytes(current, card.bytes)) continue
      const alternative = nextCardName(file, (name) => lookup(name) !== undefined || reserved.has(name))
      const readOnly = originals.has(file)
      const choice = await choose({ file, alternative, readOnly })
      if (choice === 'skip' || (readOnly && choice === 'replace')) continue
      if (choice === 'both') file = alternative
    }
    writes.set(file, { file, bytes: card.bytes, previous: existing.get(file) })
  }
  return [...writes.values()]
}
