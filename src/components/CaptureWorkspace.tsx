import {
  AlertCircle,
  CheckCircle2,
  ClipboardPaste,
  Download,
  ExternalLink,
  FolderPlus,
  Loader2,
  RotateCw,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import {
  AUDIO_COVER_FALLBACK,
  formatBytes,
  formatDuration,
  getFormatsForQuality,
  getPlatformLabel,
  normalizeFormatForQuality,
  parseUrlLines,
} from '../lib/formatters';
import type {
  CustomFolder,
  MediaFormat,
  Platform,
  QueueItem,
  VideoQuality,
} from '../types/reel';

interface CaptureWorkspaceProps {
  urlInputRef: React.RefObject<HTMLTextAreaElement | null>;
  queue: QueueItem[];
  folders: CustomFolder[];
  defaultQuality: VideoQuality;
  defaultFormat: MediaFormat;
  defaultFolderId: string;
  onChangeDefaultQuality: (q: VideoQuality) => void;
  onChangeDefaultFormat: (f: MediaFormat) => void;
  onChangeDefaultFolder: (folderId: string) => void;
  onCreateFolder: (name: string) => Promise<CustomFolder>;
  onInspectUrls: (urls: string[]) => void;
  onUpdateQueueItem: (
    id: string,
    patch: Partial<Pick<QueueItem, 'selectedQuality' | 'selectedFormat' | 'targetFolderId'>>
  ) => void;
  onApplyDefaultsToReady: () => void;
  onDownloadItem: (id: string) => void;
  onDownloadAllReady: () => void;
  onRetryItem: (id: string) => void;
  onRemoveItem: (id: string) => void;
  onClearCompleted: () => void;
  onOpenSavedInGallery: (folderId: string) => void;
  onOpenEngineCookies: () => void;
}

const PLATFORM_TABS: Array<{ id: 'all' | Platform; label: string; hint: string }> = [
  { id: 'all', label: 'All Platforms', hint: 'Paste links from any supported social platform' },
  { id: 'instagram', label: 'Instagram Reels', hint: 'instagram.com/reel/...' },
  { id: 'tiktok', label: 'TikTok', hint: 'tiktok.com/@user/video/...' },
  { id: 'youtube', label: 'YouTube Shorts', hint: 'youtube.com/shorts/...' },
  { id: 'x', label: 'X', hint: 'x.com/user/status/...' },
];

export function CaptureWorkspace({
  urlInputRef,
  queue,
  folders,
  defaultQuality,
  defaultFormat,
  defaultFolderId,
  onChangeDefaultQuality,
  onChangeDefaultFormat,
  onChangeDefaultFolder,
  onCreateFolder,
  onInspectUrls,
  onUpdateQueueItem,
  onApplyDefaultsToReady,
  onDownloadItem,
  onDownloadAllReady,
  onRetryItem,
  onRemoveItem,
  onClearCompleted,
  onOpenSavedInGallery,
  onOpenEngineCookies,
}: CaptureWorkspaceProps) {
  const [rawUrls, setRawUrls] = useState('');
  const [platformFilter, setPlatformFilter] = useState<'all' | Platform>('all');
  const [inputError, setInputError] = useState<string | null>(null);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [quickFolderName, setQuickFolderName] = useState('');

  const parsedUrls = parseUrlLines(rawUrls);
  const readyCount = queue.filter((q) => q.status === 'ready').length;
  const activeCount = queue.filter(
    (q) => q.status === 'inspecting' || q.status === 'downloading' || q.status === 'merging' || q.status === 'saving'
  ).length;
  const completedCount = queue.filter((q) => q.status === 'completed').length;

  const visibleQueue =
    platformFilter === 'all'
      ? queue
      : queue.filter((item) => item.metadata?.platform === platformFilter);

  const handlePasteClipboard = async () => {
    setInputError(null);
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setInputError('Clipboard is empty.');
        return;
      }
      setRawUrls((prev) => (prev.trim() ? `${prev.trim()}\n${text.trim()}` : text.trim()));
    } catch {
      setInputError('Clipboard read permission was blocked. Paste directly into the box with Ctrl/Cmd+V.');
      urlInputRef.current?.focus();
    }
  };

  const handleInspectSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setInputError(null);
    if (parsedUrls.length === 0) {
      setInputError('Enter at least one valid http:// or https:// reel URL.');
      return;
    }
    onInspectUrls(parsedUrls);
    setRawUrls('');
  };

  const handleQuickCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickFolderName.trim()) return;
    const created = await onCreateFolder(quickFolderName.trim());
    onChangeDefaultFolder(created.id);
    setQuickFolderName('');
    setCreatingFolder(false);
  };

  const activePlatformMeta = PLATFORM_TABS.find((t) => t.id === platformFilter) || PLATFORM_TABS[0];

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-white">Capture &amp; Batch Queue</h1>
          <p className="mt-1 text-sm text-slate-400">
            Paste one or multiple reel links, customize quality and format per clip, and save directly into your local gallery folders.
          </p>
        </div>

        {/* Platform Filter Segmented Control */}
        <div
          role="tablist"
          aria-label="Filter queue by platform"
          className="flex flex-wrap items-center gap-1 rounded-lg border border-white/8 bg-[#12151C] p-1"
        >
          {PLATFORM_TABS.map((tab) => {
            const active = platformFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setPlatformFilter(tab.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-[#191D26] text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Batch URL Intake Card */}
      <form
        onSubmit={handleInspectSubmit}
        className="rounded-xl border border-white/8 bg-[#12151C] p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor="batch-url-input" className="text-sm font-medium text-slate-200">
            Reel &amp; Video URLs (one per line for batch capture)
          </label>
          <span className="text-xs text-slate-500">{activePlatformMeta.hint}</span>
        </div>

        <textarea
          ref={urlInputRef}
          id="batch-url-input"
          rows={3}
          value={rawUrls}
          onChange={(e) => {
            setRawUrls(e.target.value);
            if (inputError) setInputError(null);
          }}
          placeholder={
            'https://www.instagram.com/reel/...\nhttps://www.tiktok.com/@creator/video/...\nhttps://youtube.com/shorts/...\nhttps://x.com/creator/status/...'
          }
          className="w-full resize-y rounded-lg border border-white/10 bg-[#0A0C10] px-3.5 py-2.5 font-mono text-xs leading-relaxed text-slate-100 placeholder:text-slate-600 focus:border-sky-400 focus:outline-none"
        />

        {inputError && (
          <div className="flex items-center gap-2 text-xs text-rose-400">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{inputError}</span>
          </div>
        )}

        {/* Batch Defaults & Submit Row */}
        <div className="flex flex-col gap-3 border-t border-white/8 pt-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-slate-400">Quality</span>
              <select
                aria-label="Default batch quality"
                value={defaultQuality}
                onChange={(e) => {
                  const nextQ = e.target.value as VideoQuality;
                  onChangeDefaultQuality(nextQ);
                  onChangeDefaultFormat(normalizeFormatForQuality(nextQ, defaultFormat));
                }}
                className="min-h-9 rounded-lg border border-white/10 bg-[#0A0C10] px-2.5 py-1.5 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
              >
                <option value="2160p">2160p 4K</option>
                <option value="1080p">1080p Full HD</option>
                <option value="720p">720p HD</option>
                <option value="480p">480p SD</option>
                <option value="audio">Audio Only</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-xs text-slate-400">Format</span>
              <select
                aria-label="Default batch format"
                value={defaultFormat}
                onChange={(e) => onChangeDefaultFormat(e.target.value as MediaFormat)}
                className="min-h-9 rounded-lg border border-white/10 bg-[#0A0C10] px-2.5 py-1.5 font-mono text-xs uppercase text-slate-100 focus:border-sky-400 focus:outline-none"
              >
                {getFormatsForQuality(defaultQuality).map((fmt) => (
                  <option key={fmt} value={fmt}>
                    {fmt.toUpperCase()}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-xs text-slate-400">Folder</span>
              <select
                aria-label="Default target folder"
                value={defaultFolderId}
                onChange={(e) => onChangeDefaultFolder(e.target.value)}
                className="min-h-9 max-w-44 rounded-lg border border-white/10 bg-[#0A0C10] px-2.5 py-1.5 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
              >
                <option value="unfiled">Unfiled</option>
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setCreatingFolder((v) => !v)}
                aria-label="Quick create folder"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-[#0A0C10] text-slate-300 hover:bg-white/5 hover:text-white"
              >
                <FolderPlus className="h-4 w-4" />
              </button>
            </div>

            {creatingFolder && (
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={quickFolderName}
                  onChange={(e) => setQuickFolderName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleQuickCreateFolder(e);
                    }
                  }}
                  placeholder="New folder..."
                  className="min-h-9 w-36 rounded-lg border border-sky-400/50 bg-[#0A0C10] px-2.5 text-xs text-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleQuickCreateFolder}
                  className="min-h-9 rounded-lg bg-white/10 px-2.5 text-xs font-medium text-white hover:bg-white/15"
                >
                  Add
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePasteClipboard}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-white/10 bg-[#191D26] px-3.5 py-2 text-xs font-medium text-slate-200 whitespace-nowrap shrink-0 transition-colors hover:bg-white/10"
            >
              <ClipboardPaste className="h-3.5 w-3.5" />
              <span>Paste Clipboard</span>
            </button>

            <button
              type="submit"
              disabled={parsedUrls.length === 0}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-sky-400 px-4 py-2 text-xs font-semibold text-slate-950 whitespace-nowrap shrink-0 transition-colors hover:bg-sky-300 disabled:opacity-45"
            >
              <span>
                Inspect {parsedUrls.length > 1 ? `${parsedUrls.length} URLs` : 'URL'}
              </span>
            </button>
          </div>
        </div>
      </form>

      {/* Queue Controls Bar */}
      {queue.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/8 pb-3">
          <div className="flex items-center gap-3 text-xs text-slate-400">
            <span>
              <span className="font-mono tabular-nums text-slate-200">{queue.length}</span> in queue
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <span className="font-mono tabular-nums text-slate-200">{readyCount}</span> ready
            </span>
            {activeCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-sky-300">
                  <span className="font-mono tabular-nums">{activeCount}</span> active
                </span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {readyCount > 0 && (
              <button
                type="button"
                onClick={onApplyDefaultsToReady}
                className="min-h-9 rounded-lg border border-white/10 bg-[#12151C] px-3 py-1.5 text-xs font-medium text-slate-300 whitespace-nowrap shrink-0 hover:bg-white/5 hover:text-white"
              >
                Apply Defaults to Ready
              </button>
            )}
            {completedCount > 0 && (
              <button
                type="button"
                onClick={onClearCompleted}
                className="min-h-9 rounded-lg border border-white/10 bg-[#12151C] px-3 py-1.5 text-xs font-medium text-slate-300 whitespace-nowrap shrink-0 hover:bg-white/5 hover:text-white"
              >
                Clear Completed
              </button>
            )}
            <button
              type="button"
              disabled={readyCount === 0}
              onClick={onDownloadAllReady}
              className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-sky-400 px-4 py-1.5 text-xs font-semibold text-slate-950 whitespace-nowrap shrink-0 transition-colors hover:bg-sky-300 disabled:opacity-45"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download Batch ({readyCount})</span>
            </button>
          </div>
        </div>
      )}

      {/* Queue List */}
      {visibleQueue.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-white/10 bg-[#12151C]/50 px-6 py-16 text-center">
          <p className="text-sm font-medium text-slate-200">
            {queue.length === 0 ? 'Your download queue is empty' : 'No clips match this platform filter'}
          </p>
          <p className="mt-1.5 max-w-md text-xs text-slate-400">
            Paste one or more links from Instagram Reels, TikTok, YouTube Shorts, or X above to inspect stream qualities and batch-download into custom folders.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {visibleQueue.map((item) => {
            const meta = item.metadata;
            const isBusy =
              item.status === 'inspecting' ||
              item.status === 'downloading' ||
              item.status === 'merging' ||
              item.status === 'saving';
            const qualityOptions = meta?.availableQualities || [
              { quality: '2160p', label: '2160p 4K', height: 2160, approxBytes: null },
              { quality: '1080p', label: '1080p Full HD', height: 1080, approxBytes: null },
              { quality: '720p', label: '720p HD', height: 720, approxBytes: null },
              { quality: '480p', label: '480p SD', height: 480, approxBytes: null },
              { quality: 'audio', label: 'Audio Only', height: null, approxBytes: null },
            ];
            const selectedQualityInfo = qualityOptions.find((q) => q.quality === item.selectedQuality);
            const allowedFormats = getFormatsForQuality(item.selectedQuality);

            return (
              <div
                key={item.id}
                className="flex flex-col gap-4 rounded-xl border border-white/8 bg-[#12151C] p-4 sm:flex-row sm:items-center"
              >
                {/* Thumbnail Preview */}
                <div className="relative h-28 w-20 shrink-0 overflow-hidden rounded-lg border border-white/8 bg-[#0A0C10]">
                  {item.status === 'inspecting' ? (
                    <div className="flex h-full w-full items-center justify-center">
                      <Loader2 className="h-5 w-5 animate-spin text-sky-400" />
                    </div>
                  ) : (
                    <img
                      src={meta?.thumbnailUrl || AUDIO_COVER_FALLBACK}
                      alt={meta?.title || 'Reel preview'}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        e.currentTarget.src = AUDIO_COVER_FALLBACK;
                      }}
                      className="h-full w-full object-cover"
                    />
                  )}
                </div>

                {/* Details + Per-Clip Controls */}
                <div className="flex flex-1 flex-col gap-3 min-w-0">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-semibold text-white">
                        {meta ? meta.title : item.sourceUrl}
                      </h3>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                        {meta ? (
                          <>
                            <span>{meta.author}</span>
                            <span aria-hidden="true">·</span>
                            <span>{getPlatformLabel(meta.platform)}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {formatDuration(meta.durationSec)}
                            </span>
                            {selectedQualityInfo?.approxBytes && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums">
                                  ~{formatBytes(selectedQualityInfo.approxBytes)}
                                </span>
                              </>
                            )}
                          </>
                        ) : (
                          <span className="truncate font-mono text-[11px]">{item.sourceUrl}</span>
                        )}
                      </div>
                    </div>

                    <a
                      href={item.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      aria-label="Open original post"
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-white/5 hover:text-slate-200"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>

                  {/* Per-item Quality, Format, and Custom Folder selectors */}
                  <div className="flex flex-wrap items-center gap-2.5">
                    <select
                      aria-label="Select video quality"
                      disabled={isBusy || item.status === 'completed'}
                      value={item.selectedQuality}
                      onChange={(e) => {
                        const nextQ = e.target.value as VideoQuality;
                        onUpdateQueueItem(item.id, {
                          selectedQuality: nextQ,
                          selectedFormat: normalizeFormatForQuality(nextQ, item.selectedFormat),
                        });
                      }}
                      className="min-h-9 rounded-lg border border-white/10 bg-[#0A0C10] px-2.5 py-1.5 text-xs text-slate-100 focus:border-sky-400 focus:outline-none disabled:opacity-60"
                    >
                      {qualityOptions.map((opt) => (
                        <option key={opt.quality} value={opt.quality}>
                          {opt.label}
                          {opt.approxBytes ? ` (~${formatBytes(opt.approxBytes)})` : ''}
                        </option>
                      ))}
                    </select>

                    <select
                      aria-label="Select file format"
                      disabled={isBusy || item.status === 'completed'}
                      value={item.selectedFormat}
                      onChange={(e) =>
                        onUpdateQueueItem(item.id, {
                          selectedFormat: e.target.value as MediaFormat,
                        })
                      }
                      className="min-h-9 rounded-lg border border-white/10 bg-[#0A0C10] px-2.5 py-1.5 font-mono text-xs uppercase text-slate-100 focus:border-sky-400 focus:outline-none disabled:opacity-60"
                    >
                      {allowedFormats.map((fmt) => (
                        <option key={fmt} value={fmt}>
                          {fmt.toUpperCase()}
                        </option>
                      ))}
                    </select>

                    <select
                      aria-label="Select target folder"
                      disabled={isBusy || item.status === 'completed'}
                      value={item.targetFolderId}
                      onChange={(e) =>
                        onUpdateQueueItem(item.id, { targetFolderId: e.target.value })
                      }
                      className="min-h-9 max-w-44 rounded-lg border border-white/10 bg-[#0A0C10] px-2.5 py-1.5 text-xs text-slate-100 focus:border-sky-400 focus:outline-none disabled:opacity-60"
                    >
                      <option value="unfiled">Unfiled</option>
                      {folders.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Progress / State Row */}
                  {(isBusy || item.status === 'completed' || item.status === 'error') && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span
                          className={`flex items-center gap-1.5 ${
                            item.status === 'error'
                              ? 'text-rose-400'
                              : item.status === 'completed'
                              ? 'text-emerald-400'
                              : 'text-sky-300'
                          }`}
                        >
                          {item.status === 'completed' && <CheckCircle2 className="h-3.5 w-3.5" />}
                          {item.status === 'error' && <AlertCircle className="h-3.5 w-3.5" />}
                          {isBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                          <span>
                            {item.status === 'error'
                              ? item.errorMessage || item.stageLabel
                              : item.stageLabel}
                          </span>
                        </span>
                        <span className="font-mono tabular-nums text-slate-400">
                          {item.speedLabel ? `${item.speedLabel} · ` : ''}
                          {item.etaLabel ? `ETA ${item.etaLabel} · ` : ''}
                          {item.progressPct}%
                        </span>
                      </div>

                      {item.status !== 'error' && (
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/8">
                          <div
                            className={`h-full transition-all duration-150 ${
                              item.status === 'completed' ? 'bg-emerald-400' : 'bg-sky-400'
                            }`}
                            style={{ width: `${item.progressPct}%` }}
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Action Controls */}
                <div className="flex shrink-0 items-center gap-2 sm:flex-col sm:items-end">
                  {item.status === 'ready' && (
                    <button
                      type="button"
                      onClick={() => onDownloadItem(item.id)}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-sky-400 px-3.5 py-1.5 text-xs font-semibold text-slate-950 whitespace-nowrap shrink-0 transition-colors hover:bg-sky-300"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Download</span>
                    </button>
                  )}

                  {item.status === 'completed' && (
                    <button
                      type="button"
                      onClick={() => onOpenSavedInGallery(item.targetFolderId)}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-1.5 text-xs font-medium text-emerald-300 whitespace-nowrap shrink-0 hover:bg-emerald-500/20"
                    >
                      <span>Open in Gallery</span>
                    </button>
                  )}

                  {item.status === 'error' && (
                    <>
                      {(item.errorMessage?.includes('cookies') ||
                        item.errorMessage?.includes('bot')) && (
                        <button
                          type="button"
                          onClick={onOpenEngineCookies}
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-300 whitespace-nowrap shrink-0 hover:bg-amber-500/20"
                        >
                          <span>Add Cookies</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onRetryItem(item.id)}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-white/10 bg-[#191D26] px-3 py-1.5 text-xs font-medium text-slate-200 whitespace-nowrap shrink-0 hover:bg-white/10"
                      >
                        <RotateCw className="h-3.5 w-3.5" />
                        <span>Retry</span>
                      </button>
                    </>
                  )}

                  {!isBusy && (
                    <button
                      type="button"
                      onClick={() => onRemoveItem(item.id)}
                      aria-label="Remove from queue"
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-rose-500/10 hover:text-rose-300"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
