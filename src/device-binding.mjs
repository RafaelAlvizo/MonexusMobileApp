// Both the page and its worker use this record to revoke delivery on this installation.
export function pushOwner(next) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('monexus-mobile-device', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('subscription');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('subscription', next === undefined ? 'readonly' : 'readwrite');
      const store = tx.objectStore('subscription');
      const op =
        next === undefined
          ? store.get('owner')
          : next
            ? store.put(next, 'owner')
            : store.delete('owner');
      tx.oncomplete = () => {
        db.close();
        resolve(op.result);
      };
      tx.onabort = () => {
        db.close();
        reject(tx.error || Error('Device settings unavailable.'));
      };
    };
  });
}
