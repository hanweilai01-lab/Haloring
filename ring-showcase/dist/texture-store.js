let databasePromise;

function database() {
  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open('haloring-textures', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('textures');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  return databasePromise;
}

export async function readTexture(key) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('textures', 'readonly');
    const request = transaction.objectStore('textures').get(key);
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error);
    transaction.onerror = () => reject(transaction.error);
  });
}

export async function writeTexture(key, value) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('textures', 'readwrite');
    transaction.objectStore('textures').put(value, key);
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
    transaction.onerror = () => reject(transaction.error);
  });
}
