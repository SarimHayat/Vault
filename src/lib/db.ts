import type { CustomFolder, SavedReel } from '../types/reel';

const DB_NAME = 'ReelVaultDB';
const DB_VERSION = 1;
const STORE_FOLDERS = 'folders';
const STORE_REELS = 'reels';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_FOLDERS)) {
        const folderStore = db.createObjectStore(STORE_FOLDERS, { keyPath: 'id' });
        folderStore.createIndex('createdAt', 'createdAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_REELS)) {
        const reelStore = db.createObjectStore(STORE_REELS, { keyPath: 'id' });
        reelStore.createIndex('folderId', 'folderId', { unique: false });
        reelStore.createIndex('platform', 'platform', { unique: false });
        reelStore.createIndex('createdAt', 'createdAt', { unique: false });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Failed to open local gallery database.'));
  });
}

function runTx<T>(
  storeName: string,
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const req = operation(store);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error('Database operation failed.'));
        tx.oncomplete = () => db.close();
        tx.onerror = () => db.close();
      })
  );
}

export async function getAllFolders(): Promise<CustomFolder[]> {
  const folders = await runTx<CustomFolder[]>(STORE_FOLDERS, 'readonly', (s) => s.getAll());
  return folders.sort((a, b) => a.createdAt - b.createdAt);
}

export async function createFolder(name: string): Promise<CustomFolder> {
  const trimmed = name.trim().slice(0, 48);
  if (!trimmed) {
    throw new Error('Folder name cannot be empty.');
  }
  const now = Date.now();
  const folder: CustomFolder = {
    id: crypto.randomUUID(),
    name: trimmed,
    createdAt: now,
    updatedAt: now,
  };
  await runTx(STORE_FOLDERS, 'readwrite', (s) => s.put(folder));
  return folder;
}

export async function renameFolder(folderId: string, nextName: string): Promise<CustomFolder> {
  const trimmed = nextName.trim().slice(0, 48);
  if (!trimmed) {
    throw new Error('Folder name cannot be empty.');
  }
  const existing = await runTx<CustomFolder | undefined>(STORE_FOLDERS, 'readonly', (s) =>
    s.get(folderId)
  );
  if (!existing) {
    throw new Error('Folder not found.');
  }
  const updated: CustomFolder = {
    ...existing,
    name: trimmed,
    updatedAt: Date.now(),
  };
  await runTx(STORE_FOLDERS, 'readwrite', (s) => s.put(updated));
  return updated;
}

export async function deleteFolderAndUnfileReels(folderId: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_FOLDERS, STORE_REELS], 'readwrite');
    const folderStore = tx.objectStore(STORE_FOLDERS);
    const reelStore = tx.objectStore(STORE_REELS);
    const index = reelStore.index('folderId');

    const cursorReq = index.openCursor(IDBKeyRange.only(folderId));
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result;
      if (cursor) {
        const reel = cursor.value as SavedReel;
        cursor.update({ ...reel, folderId: 'unfiled' });
        cursor.continue();
      }
    };

    folderStore.delete(folderId);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Failed to delete folder.'));
    };
  });
}

export async function getAllReels(): Promise<SavedReel[]> {
  const reels = await runTx<SavedReel[]>(STORE_REELS, 'readonly', (s) => s.getAll());
  return reels.sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveReelToLocalGallery(reel: SavedReel): Promise<SavedReel> {
  await runTx(STORE_REELS, 'readwrite', (s) => s.put(reel));
  return reel;
}

export async function moveReelsToFolder(reelIds: string[], folderId: string): Promise<void> {
  if (reelIds.length === 0) return;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_REELS, 'readwrite');
    const store = tx.objectStore(STORE_REELS);
    for (const id of reelIds) {
      const req = store.get(id);
      req.onsuccess = () => {
        const item = req.result as SavedReel | undefined;
        if (item) {
          store.put({ ...item, folderId });
        }
      };
    }
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Failed to move selected reels.'));
    };
  });
}

export async function deleteReelsFromGallery(reelIds: string[]): Promise<void> {
  if (reelIds.length === 0) return;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_REELS, 'readwrite');
    const store = tx.objectStore(STORE_REELS);
    for (const id of reelIds) {
      store.delete(id);
    }
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Failed to delete selected reels.'));
    };
  });
}

export async function getStorageQuotaEstimate(): Promise<{ usageBytes: number; quotaBytes: number } | null> {
  if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
    try {
      const est = await navigator.storage.estimate();
      return {
        usageBytes: est.usage || 0,
        quotaBytes: est.quota || 0,
      };
    } catch {
      return null;
    }
  }
  return null;
}
