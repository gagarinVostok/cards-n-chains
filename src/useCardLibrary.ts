import { useEffect, useRef, useState } from 'react'
import { type LoadedCard, cardFromBytes, cardName, libraryCards, loadCard, mergeLibrary } from './cards'
import { type ConflictChoice, type ImportConflict, planCardImport, readCardFiles } from './cardImport'
import { deleteStoredCard, listStoredCards, storeCards } from './cardStore'
import type { DialogRequest } from './Dialog'
import type { Strings } from './i18n'

type Library = { cards: LoadedCard[]; failed: string[] }

async function loadBundled(): Promise<Library> {
  const results = await Promise.allSettled(libraryCards.map(loadCard))
  return {
    cards: results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])),
    failed: libraryCards.filter((_, i) => results[i].status === 'rejected').map((c) => c.file),
  }
}

export function useCardLibrary(t: Strings, setMessage: (text: string) => void) {
  const [library, setLibrary] = useState<Library>({ cards: [], failed: [] })
  const [busy, setBusy] = useState(true)
  const [storageError, setStorageError] = useState(false)
  const [conflict, setConflict] = useState<DialogRequest | null>(null)
  const bundled = useRef<Promise<Library> | null>(null)
  const getBundled = () => bundled.current ??= loadBundled()

  async function refresh() {
    const fromBuild = await getBundled()
    const failed = [...fromBuild.failed]
    try {
      const stored = await listStoredCards()
      const browser = stored.flatMap((c) => {
        try {
          return [cardFromBytes(c.file, c.bytes.slice().buffer, 'browser')]
        } catch {
          failed.push(c.file)
          return []
        }
      })
      setLibrary({ cards: mergeLibrary(fromBuild.cards, browser), failed })
      setStorageError(false)
    } catch {
      setStorageError(true)
      setLibrary((previous) => previous.cards.length ? previous : fromBuild)
    }
  }

  useEffect(() => { void refresh().finally(() => setBusy(false)) }, [])

  function choose({ file, alternative, readOnly }: ImportConflict) {
    return new Promise<ConflictChoice>((resolve) => {
      setConflict({
        title: t.conflictTitle(file),
        body: t.conflictBody(alternative, readOnly),
        cancelLabel: t.skip,
        onCancel: () => resolve('skip'),
        secondary: readOnly ? undefined : { label: t.replace, action: () => resolve('replace') },
        confirmLabel: t.keepBoth,
        onConfirm: () => resolve('both'),
      })
    })
  }

  async function importFiles(files: File[]) {
    setBusy(true)
    try {
      const { cards } = await readCardFiles(files)
      if (!cards.length) return setMessage(t.importNone)
      const originals = (await getBundled()).cards.map(({ file, bank }) => ({ file, bytes: bank.bytes }))
      const writes = await planCardImport(cards, await listStoredCards(), originals, choose)
      if (writes.length) await storeCards(writes)
      await refresh()
      setMessage(t.importDone(writes.length, files.length - writes.length))
    } catch {
      setMessage(t.importFailed)
    } finally {
      setBusy(false)
    }
  }

  function deleteRequest(card: LoadedCard): DialogRequest {
    const name = cardName(card.file)
    return {
      title: t.deleteTitle(name),
      body: t.deleteBody,
      preferCancel: true,
      confirmLabel: t.deleteConfirm,
      onConfirm: async () => {
        setBusy(true)
        try {
          await deleteStoredCard(card.storedFile ?? card.file, card.bank.bytes)
          await refresh()
          setMessage(t.deleted(name))
        } catch {
          setMessage(t.deleteFailed)
        } finally {
          setBusy(false)
        }
      },
    }
  }

  return { library, busy, storageError, conflict, closeConflict: () => setConflict(null), importFiles, deleteRequest }
}
