import { sameBytes } from './librarian'
import type { CardWrite, ImportedCard } from './cardImport'

/**
 * Card dumps the user added from their own computer, kept in this browser only (IndexedDB).
 * Nothing is uploaded: the files never leave the device.
 */
const DB_NAME = 'cards-n-chains'
const STORE = 'cards'

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB unavailable'))
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'file' })
    let blocked = false
    request.onblocked = () => {
      blocked = true
      reject(new Error('IndexedDB blocked'))
    }
    request.onsuccess = () => {
      if (blocked) return request.result.close()
      request.result.onversionchange = () => request.result.close()
      resolve(request.result)
    }
    request.onerror = () => reject(request.error)
  })
}

async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open()
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode)
      transaction.onabort = () => reject(transaction.error ?? new Error('Card changed during operation'))
      try {
        const request = action(transaction.objectStore(STORE))
        transaction.oncomplete = () => resolve(request ? request.result : undefined)
      } catch (error) {
        transaction.abort()
        reject(error)
      }
    })
  } finally {
    db.close()
  }
}

export async function listStoredCards(): Promise<ImportedCard[]> {
  const rows = (await run<ImportedCard[]>('readonly', (store) => store.getAll())) ?? []
  return rows.map((row) => ({ file: row.file, bytes: new Uint8Array(row.bytes) }))
}

/** A different tab may have edited the library while the confirmation dialog was open. */
function ifUnchanged(store: IDBObjectStore, file: string, previous: Uint8Array, write: () => void) {
  const check = store.get(file)
  check.onsuccess = () => {
    if (!check.result || !sameBytes(previous, check.result.bytes)) store.transaction.abort()
    else write()
  }
}

export function storeCards(cards: CardWrite[]) {
  return run('readwrite', (store) => {
    for (const { file, bytes, previous } of cards) {
      if (previous) ifUnchanged(store, file, previous, () => store.put({ file, bytes }))
      else store.add({ file, bytes })
    }
  })
}

export function deleteStoredCard(file: string, previous: Uint8Array) {
  return run('readwrite', (store) => ifUnchanged(store, file, previous, () => store.delete(file)))
}
