import { Download, ExternalLink, FolderOutput, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  AUDIO_COVER_FALLBACK,
  formatBytes,
  formatDuration,
  formatShortDate,
  getPlatformLabel,
} from '../lib/formatters';
import type { CustomFolder, SavedReel } from '../types/reel';

interface ReelPlayerModalProps {
  reel: SavedReel | null;
  folders: CustomFolder[];
  linkedDirectoryName: string | null;
  onClose: () => void;
  onMoveFolder: (reelId: string, folderId: string) => Promise<void>;
  onSaveToDevice: (reel: SavedReel) => void;
  onExportToDisk: (reel: SavedReel) => Promise<void>;
  onDelete: (reelId: string) => Promise<void>;
}

export function ReelPlayerModal({
  reel,
  folders,
  linkedDirectoryName,
  onClose,
  onMoveFolder,
  onSaveToDevice,
  onExportToDisk,
  onDelete,
}: ReelPlayerModalProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);

  const mediaUrl = useMemo(() => {
    if (!reel) return null;
    return URL.createObjectURL(reel.videoBlob);
  }, [reel]);

  const thumbUrl = useMemo(() => {
    if (!reel?.thumbnailBlob) return null;
    return URL.createObjectURL(reel.thumbnailBlob);
  }, [reel]);

  useEffect(() => {
    return () => {
      if (mediaUrl) URL.revokeObjectURL(mediaUrl);
      if (thumbUrl) URL.revokeObjectURL(thumbUrl);
    };
  }, [mediaUrl, thumbUrl]);

  useEffect(() => {
    setConfirmDelete(false);
    if (!reel) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [reel, onClose]);

  if (!reel || !mediaUrl) return null;

  const isAudio = reel.format === 'mp3' || reel.format === 'm4a' || reel.quality === 'audio';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={reel.title}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-white/10 bg-[#12151C] md:flex-row"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Media Viewport */}
        <div className="relative flex flex-1 items-center justify-center bg-[#060709] p-4 min-h-[300px] md:min-h-[480px]">
          {isAudio ? (
            <div className="flex w-full max-w-sm flex-col items-center gap-5">
              <img
                src={thumbUrl || AUDIO_COVER_FALLBACK}
                alt={reel.title}
                referrerPolicy="no-referrer"
                className="aspect-[3/4] w-56 rounded-lg border border-white/10 object-cover"
              />
              <audio src={mediaUrl} controls autoPlay className="w-full" />
            </div>
          ) : (
            <video
              src={mediaUrl}
              poster={thumbUrl || undefined}
              controls
              autoPlay
              playsInline
              className="max-h-[75vh] w-full rounded-lg object-contain"
            />
          )}
        </div>

        {/* Metadata & Local Actions Sidebar */}
        <div className="flex w-full flex-col justify-between border-t border-white/8 p-5 md:w-80 md:border-t-0 md:border-l">
          <div className="space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-white leading-snug">{reel.title}</h2>
                <p className="mt-1 text-xs text-slate-400">
                  {reel.author} · {getPlatformLabel(reel.platform)}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close preview"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Clean unboxed technical specifications */}
            <dl className="grid grid-cols-2 gap-y-3 gap-x-4 border-y border-white/8 py-4 text-xs">
              <div>
                <dt className="text-slate-500">Quality</dt>
                <dd className="mt-0.5 font-mono tabular-nums text-slate-200">
                  {reel.quality === 'audio' ? 'Audio Only' : reel.quality}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Format</dt>
                <dd className="mt-0.5 font-mono uppercase text-slate-200">{reel.format}</dd>
              </div>
              <div>
                <dt className="text-slate-500">File Size</dt>
                <dd className="mt-0.5 font-mono tabular-nums text-slate-200">
                  {formatBytes(reel.fileSizeBytes)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Duration</dt>
                <dd className="mt-0.5 font-mono tabular-nums text-slate-200">
                  {formatDuration(reel.durationSec)}
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="text-slate-500">Saved Locally</dt>
                <dd className="mt-0.5 font-mono tabular-nums text-slate-300">
                  {formatShortDate(reel.createdAt)}
                </dd>
              </div>
            </dl>

            {/* Folder Assignment */}
            <div className="space-y-1.5">
              <label htmlFor="modal-folder-select" className="block text-xs font-medium text-slate-400">
                Custom Folder
              </label>
              <select
                id="modal-folder-select"
                value={reel.folderId || 'unfiled'}
                onChange={(e) => void onMoveFolder(reel.id, e.target.value)}
                className="w-full min-h-10 rounded-lg border border-white/10 bg-[#0A0C10] px-3 py-2 text-sm text-slate-100 focus:border-sky-400 focus:outline-none"
              >
                <option value="unfiled">Unfiled</option>
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </div>

            <a
              href={reel.sourceUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-sky-300"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Open original source link</span>
            </a>
          </div>

          <div className="mt-6 space-y-2 pt-4 border-t border-white/8">
            <button
              type="button"
              onClick={() => onSaveToDevice(reel)}
              className="flex w-full min-h-10 items-center justify-center gap-2 rounded-lg bg-sky-400 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-300"
            >
              <Download className="h-4 w-4" />
              <span>Save File to Device</span>
            </button>

            {linkedDirectoryName && (
              <button
                type="button"
                onClick={() => void onExportToDisk(reel)}
                className="flex w-full min-h-10 items-center justify-center gap-2 rounded-lg border border-white/10 bg-[#191D26] px-4 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10"
              >
                <FolderOutput className="h-4 w-4" />
                <span>Write to “{linkedDirectoryName}”</span>
              </button>
            )}

            {confirmDelete ? (
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={async () => {
                    await onDelete(reel.id);
                    onClose();
                  }}
                  className="flex-1 min-h-9 rounded-lg bg-rose-500/20 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/30"
                >
                  Confirm Delete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="min-h-9 rounded-lg border border-white/10 px-3 py-1.5 text-xs text-slate-300 hover:bg-white/5"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="flex w-full min-h-9 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-slate-400 transition-colors hover:bg-rose-500/10 hover:text-rose-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete from Local Gallery</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
