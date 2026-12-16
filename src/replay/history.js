// Reuse a single open connection so pagehide can enqueue the final snapshot synchronously.
let db

export function openHistory() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('rda-drives', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('replays')
    req.onerror = () => reject(req.error)
    req.onsuccess = () => {
      db = req.result
      const read = db.transaction('replays').objectStore('replays').get('last')
      read.onsuccess = () => resolve(read.result)
      read.onerror = () => reject(read.error)
    }
  })
}

export function saveHistory(record) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('replays', 'readwrite')
    tx.objectStore('replays').put(record, 'last')
    tx.oncomplete = resolve
    tx.onabort = () => reject(tx.error)
  })
}
