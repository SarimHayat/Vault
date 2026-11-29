import type { CustomFolder, SavedReel } from '../types/reel';

export interface DiskDirectoryHandle {
  name: string;
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<DiskDirectoryHandle>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<{
    createWritable(): Promise<{
      write(data: Blob): Promise<void>;
      close(): Promise<void>;
    }>;
  }>;
}

declare global {
  interface Window {
    showDirectoryPicker?: (options?: { mode?: 'read' | 'readwrite' }) => Promise<DiskDirectoryHandle>;
  }
}

export function isDirectoryPickerSupported(): boolean {
  return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';
}

function safeFileSegment(value: string, fallback: string): string {
  const cleaned = (value || '')
    .replace(/[\x00-\x1F\x7F<>:"/\\|?*]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 72);
  return cleaned || fallback;
}

export function buildExportFilename(reel: SavedReel): string {
  const base = safeFileSegment(reel.title, 'reel_clip');
  const ext = reel.format || 'mp4';
  return `${base}.${ext}`;
}

export function triggerBrowserFileDownload(reel: SavedReel): void {
  const url = URL.createObjectURL(reel.videoBlob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = buildExportFilename(reel);
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export async function pickDiskExportDirectory(): Promise<{
  handle: DiskDirectoryHandle | null;
  fallbackReason?: string;
}> {
  if (!isDirectoryPickerSupported() || !window.showDirectoryPicker) {
    return {
      handle: null,
      fallbackReason: 'Direct folder access is unavailable in this browser. Standard file downloads will be used.',
    };
  }

  try {
    const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
    return { handle };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { handle: null };
    }
    if (err instanceof DOMException && err.name === 'SecurityError') {
      return {
        handle: null,
        fallbackReason: 'Embedded preview frames restrict direct disk directory access. Using browser downloads instead.',
      };
    }
    return {
      handle: null,
      fallbackReason: err instanceof Error ? err.message : 'Unable to open disk folder picker.',
    };
  }
}

export async function writeReelToDiskDirectory(
  rootHandle: DiskDirectoryHandle,
  reel: SavedReel,
  folderName: string
): Promise<void> {
  const safeFolder = safeFileSegment(folderName, 'Unfiled');
  const folderHandle = await rootHandle.getDirectoryHandle(safeFolder, { create: true });
  const fileHandle = await folderHandle.getFileHandle(buildExportFilename(reel), { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(reel.videoBlob);
  await writable.close();
}

export async function exportReelsBatch(params: {
  reels: SavedReel[];
  folders: CustomFolder[];
  rootHandle: DiskDirectoryHandle | null;
}): Promise<{ exportedCount: number; method: 'directory' | 'browser' }> {
  const { reels, folders, rootHandle } = params;
  const folderMap = new Map(folders.map((f) => [f.id, f.name]));

  if (rootHandle) {
    let exportedCount = 0;
    for (const reel of reels) {
      const folderName = folderMap.get(reel.folderId) || 'Unfiled';
      await writeReelToDiskDirectory(rootHandle, reel, folderName);
      exportedCount++;
    }
    return { exportedCount, method: 'directory' };
  }

  // Stagger standard downloads cleanly so browser doesn't drop multiple downloads
  for (let i = 0; i < reels.length; i++) {
    triggerBrowserFileDownload(reels[i]);
    if (i < reels.length - 1) {
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  return { exportedCount: reels.length, method: 'browser' };
}
