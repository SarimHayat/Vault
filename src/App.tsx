import { CheckCircle2, Info, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BottomDock, type DockDestination } from './components/BottomDock';
import { CaptureWorkspace } from './components/CaptureWorkspace';
import { EngineUpdateBanner } from './components/EngineUpdateBanner';
import { EngineWorkspace } from './components/EngineWorkspace';
import { FoldersWorkspace } from './components/FoldersWorkspace';
import { GalleryWorkspace } from './components/GalleryWorkspace';
import { ReelPlayerModal } from './components/ReelPlayerModal';
import { TopBar } from './components/TopBar';
import { WorkspaceSidebar } from './components/WorkspaceSidebar';
import {
  clearEngineCookiesApi,
  fetchDownloadedBlob,
  fetchEngineStatus,
  fetchThumbnailBlob,
  inspectUrlApi,
  saveEngineCookiesApi,
  startDownloadJobApi,
  triggerEngineUpdate,
  waitForJobCompletion,
} from './lib/api';
import {
  createFolder,
  deleteFolderAndUnfileReels,
  deleteReelsFromGallery,
  getAllFolders,
  getAllReels,
  moveReelsToFolder,
  renameFolder,
  saveReelToLocalGallery,
} from './lib/db';
import {
  type DiskDirectoryHandle,
  exportReelsBatch,
  pickDiskExportDirectory,
  triggerBrowserFileDownload,
  writeReelToDiskDirectory,
} from './lib/diskExport';
import { detectPlatformClientFallback } from './lib/platformDetect';
import { normalizeFormatForQuality } from './lib/formatters';
import type {
  CustomFolder,
  EngineStatus,
  MediaFormat,
  QueueItem,
  SavedReel,
  VideoQuality,
  WorkspaceView,
} from './types/reel';

interface ToastMessage {
  id: string;
  tone: 'success' | 'info' | 'error';
  text: string;
}

const AUTO_CHECK_KEY = 'reelvault.engineAutoCheck';

export default function App() {
  const [activeView, setActiveView] = useState<WorkspaceView>('capture');
  const [selectedFolderId, setSelectedFolderId] = useState<string>('all');

  const [folders, setFolders] = useState<CustomFolder[]>([]);
  const [reels, setReels] = useState<SavedReel[]>([]);
  const [activePlayerReel, setActivePlayerReel] = useState<SavedReel | null>(null);

  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [defaultQuality, setDefaultQuality] = useState<VideoQuality>('1080p');
  const [defaultFormat, setDefaultFormat] = useState<MediaFormat>('mp4');
  const [defaultFolderId, setDefaultFolderId] = useState<string>('unfiled');

  const [engineStatus, setEngineStatus] = useState<EngineStatus | null>(null);
  const [checkingEngine, setCheckingEngine] = useState(false);
  const [updatingEngine, setUpdatingEngine] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [autoCheckEnabled, setAutoCheckEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem(AUTO_CHECK_KEY) !== 'false';
    } catch {
      return true;
    }
  });

  const [linkedDirHandle, setLinkedDirHandle] = useState<DiskDirectoryHandle | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const urlInputRef = useRef<HTMLTextAreaElement | null>(null);
  const queueRef = useRef<QueueItem[]>(queue);
  queueRef.current = queue;

  const pushToast = useCallback((tone: ToastMessage['tone'], text: string) => {
    const id = crypto.randomUUID();
    setToasts((prev) => [...prev.slice(-3), { id, tone, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5000);
  }, []);

  const refreshGallery = useCallback(async () => {
    const [loadedFolders, loadedReels] = await Promise.all([getAllFolders(), getAllReels()]);
    setFolders(loadedFolders);
    setReels(loadedReels);
  }, []);

  useEffect(() => {
    void refreshGallery().catch((err) => {
      pushToast('error', err instanceof Error ? err.message : 'Unable to open local gallery.');
    });
  }, [refreshGallery, pushToast]);

  const checkEngineUpdates = useCallback(
    async (force = false) => {
      setCheckingEngine(true);
      try {
        const status = await fetchEngineStatus(force);
        setEngineStatus(status);
        if (force && !status.updateAvailable && status.installed) {
          pushToast('success', `Download engine ${status.currentVersion} is up to date.`);
        }
      } catch (err) {
        if (force) {
          pushToast('error', err instanceof Error ? err.message : 'Failed to check engine status.');
        }
      } finally {
        setCheckingEngine(false);
      }
    },
    [pushToast]
  );

  useEffect(() => {
    if (autoCheckEnabled) {
      void checkEngineUpdates(false);
    } else {
      // Still fetch installed version quietly without forcing remote check if disabled
      void checkEngineUpdates(false);
    }
  }, [autoCheckEnabled, checkEngineUpdates]);

  const handleToggleAutoCheck = (enabled: boolean) => {
    setAutoCheckEnabled(enabled);
    try {
      localStorage.setItem(AUTO_CHECK_KEY, String(enabled));
    } catch {
      // Ignore storage failure
    }
  };

  const handleUpdateEngine = async () => {
    setUpdatingEngine(true);
    try {
      const updated = await triggerEngineUpdate();
      setEngineStatus(updated);
      setBannerDismissed(false);
      pushToast(
        'success',
        `Download engine updated to ${updated.currentVersion || 'latest release'}.`
      );
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Engine update failed.');
    } finally {
      setUpdatingEngine(false);
    }
  };

  const handleCreateFolder = async (name: string): Promise<CustomFolder> => {
    const folder = await createFolder(name);
    await refreshGallery();
    pushToast('success', `Created folder "${folder.name}".`);
    return folder;
  };

  const handleRenameFolder = async (folderId: string, name: string) => {
    await renameFolder(folderId, name);
    await refreshGallery();
    pushToast('success', `Renamed folder to "${name}".`);
  };

  const handleDeleteFolder = async (folderId: string) => {
    await deleteFolderAndUnfileReels(folderId);
    if (selectedFolderId === folderId) {
      setSelectedFolderId('all');
    }
    if (defaultFolderId === folderId) {
      setDefaultFolderId('unfiled');
    }
    await refreshGallery();
    pushToast('info', 'Folder deleted. Saved clips moved to Unfiled.');
  };

  const handleInspectUrls = async (urls: string[]) => {
    const newItems: QueueItem[] = urls.map((url) => ({
      id: crypto.randomUUID(),
      sourceUrl: url,
      status: 'inspecting',
      progressPct: 12,
      stageLabel: 'Inspecting media metadata...',
      metadata: null,
      selectedQuality: defaultQuality,
      selectedFormat: defaultFormat,
      targetFolderId: defaultFolderId,
    }));

    setQueue((prev) => [...newItems, ...prev]);

    // Inspect up to 3 URLs concurrently
    const pending = [...newItems];
    const worker = async () => {
      while (pending.length > 0) {
        const current = pending.shift();
        if (!current) break;
        try {
          const meta = await inspectUrlApi(current.sourceUrl);
          setQueue((prev) =>
            prev.map((q) => {
              if (q.id !== current.id) return q;
              const qualityAvailable = meta.availableQualities.some(
                (opt) => opt.quality === q.selectedQuality
              );
              const pickedQuality = qualityAvailable
                ? q.selectedQuality
                : meta.availableQualities[0]?.quality || '1080p';
              return {
                ...q,
                status: 'ready',
                progressPct: 0,
                stageLabel: 'Ready to download',
                metadata: meta,
                selectedQuality: pickedQuality,
                selectedFormat: normalizeFormatForQuality(pickedQuality, q.selectedFormat),
              };
            })
          );
        } catch (err) {
          setQueue((prev) =>
            prev.map((q) =>
              q.id === current.id
                ? {
                    ...q,
                    status: 'error',
                    progressPct: 0,
                    stageLabel: 'Inspection failed',
                    errorMessage:
                      err instanceof Error ? err.message : 'Unable to inspect this URL.',
                  }
                : q
            )
          );
        }
      }
    };

    await Promise.all([worker(), worker(), worker()]);
  };

  const handleUpdateQueueItem = (
    id: string,
    patch: Partial<Pick<QueueItem, 'selectedQuality' | 'selectedFormat' | 'targetFolderId'>>
  ) => {
    setQueue((prev) => prev.map((q) => (q.id === id ? { ...q, ...patch } : q)));
  };

  const handleApplyDefaultsToReady = () => {
    setQueue((prev) =>
      prev.map((q) =>
        q.status === 'ready'
          ? {
              ...q,
              selectedQuality: defaultQuality,
              selectedFormat: normalizeFormatForQuality(defaultQuality, defaultFormat),
              targetFolderId: defaultFolderId,
            }
          : q
      )
    );
    pushToast('info', 'Applied default quality, format, and folder to ready items.');
  };

  const downloadQueueItem = useCallback(
    async (itemId: string) => {
      const target = queueRef.current.find((q) => q.id === itemId);
      if (!target) return;

      setQueue((prev) =>
        prev.map((q) =>
          q.id === itemId
            ? {
                ...q,
                status: 'downloading',
                progressPct: 5,
                stageLabel: 'Starting download...',
                errorMessage: undefined,
              }
            : q
        )
      );

      try {
        const jobId = await startDownloadJobApi({
          url: target.sourceUrl,
          quality: target.selectedQuality,
          format: target.selectedFormat,
          title: target.metadata?.title,
        });

        await waitForJobCompletion(jobId, (evt) => {
          setQueue((prev) =>
            prev.map((q) => {
              if (q.id !== itemId) return q;
              const mappedStatus =
                evt.status === 'merging'
                  ? 'merging'
                  : evt.status === 'error'
                  ? 'error'
                  : 'downloading';
              return {
                ...q,
                status: mappedStatus,
                progressPct: evt.progressPct,
                stageLabel: evt.stageLabel,
                speedLabel: evt.speedLabel,
                etaLabel: evt.etaLabel,
                errorMessage: evt.errorMessage,
              };
            })
          );
        });

        setQueue((prev) =>
          prev.map((q) =>
            q.id === itemId
              ? {
                  ...q,
                  status: 'saving',
                  progressPct: 96,
                  stageLabel: 'Saving to local gallery...',
                  speedLabel: undefined,
                  etaLabel: undefined,
                }
              : q
          )
        );

        const [{ blob, mimeType }, thumbnailBlob] = await Promise.all([
          fetchDownloadedBlob(jobId),
          fetchThumbnailBlob(target.metadata?.thumbnailUrl || null),
        ]);

        const savedReel: SavedReel = {
          id: crypto.randomUUID(),
          title: target.metadata?.title || 'Downloaded Reel',
          author: target.metadata?.author || 'Creator',
          platform:
            target.metadata?.platform || detectPlatformClientFallback(target.sourceUrl),
          sourceUrl: target.sourceUrl,
          folderId: target.targetFolderId || 'unfiled',
          quality: target.selectedQuality,
          format: target.selectedFormat,
          width: target.metadata?.width ?? null,
          height: target.metadata?.height ?? null,
          durationSec: target.metadata?.durationSec ?? 0,
          fileSizeBytes: blob.size,
          mimeType,
          videoBlob: blob,
          thumbnailBlob,
          createdAt: Date.now(),
        };

        await saveReelToLocalGallery(savedReel);

        if (linkedDirHandle) {
          const folderName =
            folders.find((f) => f.id === savedReel.folderId)?.name || 'Unfiled';
          await writeReelToDiskDirectory(linkedDirHandle, savedReel, folderName).catch(() => {});
        }

        await refreshGallery();

        setQueue((prev) =>
          prev.map((q) =>
            q.id === itemId
              ? {
                  ...q,
                  status: 'completed',
                  progressPct: 100,
                  stageLabel: 'Saved to local gallery',
                  savedReelId: savedReel.id,
                }
              : q
          )
        );
      } catch (err) {
        setQueue((prev) =>
          prev.map((q) =>
            q.id === itemId
              ? {
                  ...q,
                  status: 'error',
                  progressPct: 0,
                  stageLabel: 'Download failed',
                  speedLabel: undefined,
                  etaLabel: undefined,
                  errorMessage:
                    err instanceof Error ? err.message : 'Unable to download this reel.',
                }
              : q
          )
        );
      }
    },
    [folders, linkedDirHandle, refreshGallery]
  );

  const handleDownloadAllReady = async () => {
    const readyIds = queueRef.current
      .filter((q) => q.status === 'ready')
      .map((q) => q.id);
    if (readyIds.length === 0) return;

    const remaining = [...readyIds];
    const worker = async () => {
      while (remaining.length > 0) {
        const nextId = remaining.shift();
        if (!nextId) break;
        await downloadQueueItem(nextId);
      }
    };

    // Process up to 2 concurrent downloads
    await Promise.all([worker(), worker()]);
    pushToast('success', `Batch download finished (${readyIds.length} clip${readyIds.length === 1 ? '' : 's'}).`);
  };

  const handleRetryItem = async (id: string) => {
    const item = queue.find((q) => q.id === id);
    if (!item) return;
    if (!item.metadata) {
      setQueue((prev) => prev.filter((q) => q.id !== id));
      await handleInspectUrls([item.sourceUrl]);
    } else {
      await downloadQueueItem(id);
    }
  };

  const handleConnectDiskFolder = async () => {
    const { handle, fallbackReason } = await pickDiskExportDirectory();
    if (handle) {
      setLinkedDirHandle(handle);
      pushToast('success', `Linked disk folder "${handle.name}" for folder exports.`);
    } else if (fallbackReason) {
      pushToast('info', fallbackReason);
    }
  };

  const handleExportReels = async (targetReels: SavedReel[]) => {
    if (targetReels.length === 0) return;
    try {
      const result = await exportReelsBatch({
        reels: targetReels,
        folders,
        rootHandle: linkedDirHandle,
      });
      pushToast(
        'success',
        result.method === 'directory'
          ? `Exported ${result.exportedCount} clip${result.exportedCount === 1 ? '' : 's'} into "${linkedDirHandle?.name}".`
          : `Downloaded ${result.exportedCount} clip${result.exportedCount === 1 ? '' : 's'} to your device.`
      );
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Export failed.');
    }
  };

  const handleMoveReels = async (reelIds: string[], folderId: string) => {
    await moveReelsToFolder(reelIds, folderId);
    await refreshGallery();
    if (activePlayerReel && reelIds.includes(activePlayerReel.id)) {
      setActivePlayerReel((prev) => (prev ? { ...prev, folderId } : null));
    }
    pushToast('success', 'Updated folder assignment.');
  };

  const handleDeleteReels = async (reelIds: string[]) => {
    await deleteReelsFromGallery(reelIds);
    await refreshGallery();
    pushToast('info', `Deleted ${reelIds.length} clip${reelIds.length === 1 ? '' : 's'} from local gallery.`);
  };

  const handlePrimaryTopAction = () => {
    setActiveView('capture');
    setTimeout(() => {
      urlInputRef.current?.focus();
    }, 50);
  };

  const unfiledCount = reels.filter((r) => !r.folderId || r.folderId === 'unfiled').length;

  const handleDockSelect = (destination: DockDestination) => {
    if (destination === 'capture') {
      setActiveView('capture');
    } else if (destination === 'gallery') {
      if (selectedFolderId === 'unfiled') {
        setSelectedFolderId('all');
      }
      setActiveView('gallery');
    } else if (destination === 'unfiled') {
      setSelectedFolderId('unfiled');
      setActiveView('gallery');
    } else if (destination === 'folders') {
      setActiveView('folders');
    } else if (destination === 'engine') {
      setActiveView('engine');
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#0A0C10] text-slate-100">
      <TopBar
        activeView={activeView}
        onNavigate={setActiveView}
        onPrimaryAction={handlePrimaryTopAction}
      />

      <EngineUpdateBanner
        status={engineStatus}
        updating={updatingEngine}
        dismissed={bannerDismissed}
        onUpdate={handleUpdateEngine}
        onDismiss={() => setBannerDismissed(true)}
        onViewNotes={() => setActiveView('engine')}
      />

      <div className="flex flex-1 min-h-0">
        <WorkspaceSidebar
          activeView={activeView}
          selectedFolderId={selectedFolderId}
          folders={folders}
          reels={reels}
          queueCount={queue.length}
          engineStatus={engineStatus}
          linkedDirectoryName={linkedDirHandle?.name || null}
          onNavigate={setActiveView}
          onSelectFolder={setSelectedFolderId}
          onCreateFolder={async (name) => {
            await handleCreateFolder(name);
          }}
          onRenameFolder={handleRenameFolder}
          onDeleteFolder={handleDeleteFolder}
          onConnectDiskFolder={handleConnectDiskFolder}
          onSyncAllToDisk={() => void handleExportReels(reels)}
        />

        <main className="flex-1 overflow-y-auto pb-24">
          {activeView === 'capture' && (
            <CaptureWorkspace
              urlInputRef={urlInputRef}
              queue={queue}
              folders={folders}
              defaultQuality={defaultQuality}
              defaultFormat={defaultFormat}
              defaultFolderId={defaultFolderId}
              onChangeDefaultQuality={setDefaultQuality}
              onChangeDefaultFormat={setDefaultFormat}
              onChangeDefaultFolder={setDefaultFolderId}
              onCreateFolder={handleCreateFolder}
              onInspectUrls={(urls) => void handleInspectUrls(urls)}
              onUpdateQueueItem={handleUpdateQueueItem}
              onApplyDefaultsToReady={handleApplyDefaultsToReady}
              onDownloadItem={(id) => void downloadQueueItem(id)}
              onDownloadAllReady={() => void handleDownloadAllReady()}
              onRetryItem={(id) => void handleRetryItem(id)}
              onRemoveItem={(id) => setQueue((prev) => prev.filter((q) => q.id !== id))}
              onClearCompleted={() =>
                setQueue((prev) => prev.filter((q) => q.status !== 'completed'))
              }
              onOpenSavedInGallery={(folderId) => {
                setSelectedFolderId(folderId || 'all');
                setActiveView('gallery');
              }}
              onOpenEngineCookies={() => setActiveView('engine')}
            />
          )}

          {activeView === 'gallery' && (
            <GalleryWorkspace
              selectedFolderId={selectedFolderId}
              folders={folders}
              reels={reels}
              linkedDirectoryName={linkedDirHandle?.name || null}
              onSelectReel={setActivePlayerReel}
              onGoToCapture={handlePrimaryTopAction}
              onSaveReelToDevice={triggerBrowserFileDownload}
              onExportReels={handleExportReels}
              onMoveReels={handleMoveReels}
              onDeleteReels={handleDeleteReels}
            />
          )}

          {activeView === 'folders' && (
            <FoldersWorkspace
              folders={folders}
              reels={reels}
              linkedDirectoryName={linkedDirHandle?.name || null}
              onCreateFolder={handleCreateFolder}
              onRenameFolder={handleRenameFolder}
              onDeleteFolder={handleDeleteFolder}
              onOpenFolder={(folderId) => {
                setSelectedFolderId(folderId);
                setActiveView('gallery');
              }}
              onExportFolder={handleExportReels}
              onConnectDiskFolder={handleConnectDiskFolder}
            />
          )}

          {activeView === 'engine' && (
            <EngineWorkspace
              status={engineStatus}
              checking={checkingEngine}
              updating={updatingEngine}
              autoCheckEnabled={autoCheckEnabled}
              onToggleAutoCheck={handleToggleAutoCheck}
              onCheckUpdates={() => void checkEngineUpdates(true)}
              onUpdateEngine={() => void handleUpdateEngine()}
              onSaveCookies={async (cookiesText) => {
                const res = await saveEngineCookiesApi(cookiesText);
                await checkEngineUpdates(false);
                pushToast('success', `Saved ${res.cookieCount} session cookies for engine extraction.`);
              }}
              onClearCookies={async () => {
                await clearEngineCookiesApi();
                await checkEngineUpdates(false);
                pushToast('info', 'Cleared saved session cookies.');
              }}
            />
          )}
        </main>
      </div>

      <ReelPlayerModal
        reel={activePlayerReel}
        folders={folders}
        linkedDirectoryName={linkedDirHandle?.name || null}
        onClose={() => setActivePlayerReel(null)}
        onMoveFolder={async (reelId, folderId) => {
          await handleMoveReels([reelId], folderId);
        }}
        onSaveToDevice={triggerBrowserFileDownload}
        onExportToDisk={async (reel) => {
          await handleExportReels([reel]);
        }}
        onDelete={async (reelId) => {
          await handleDeleteReels([reelId]);
        }}
      />

      <BottomDock
        activeView={activeView}
        selectedFolderId={selectedFolderId}
        queueCount={queue.length}
        unfiledCount={unfiledCount}
        updateAvailable={Boolean(engineStatus?.updateAvailable)}
        onSelect={handleDockSelect}
      />

      {/* Non-intrusive Studio Toasts */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-20 right-4 z-50 flex max-w-sm flex-col gap-2 md:bottom-24"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className="flex items-start gap-2.5 rounded-lg border border-white/12 bg-[#191D26] px-3.5 py-2.5 text-xs text-slate-100 shadow-lg"
            >
              {toast.tone === 'success' ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              ) : (
                <Info
                  className={`mt-0.5 h-4 w-4 shrink-0 ${
                    toast.tone === 'error' ? 'text-rose-400' : 'text-sky-400'
                  }`}
                />
              )}
              <span className="flex-1 leading-relaxed">{toast.text}</span>
              <button
                type="button"
                aria-label="Close notification"
                onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
