import {
  CheckSquare,
  Download,
  FolderOutput,
  Play,
  Search,
  Square,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  AUDIO_COVER_FALLBACK,
  formatBytes,
  formatDuration,
  getPlatformLabel,
} from '../lib/formatters';
import type { CustomFolder, MediaFormat, Platform, SavedReel } from '../types/reel';

interface GalleryWorkspaceProps {
  selectedFolderId: string;
  folders: CustomFolder[];
  reels: SavedReel[];
  linkedDirectoryName: string | null;
  onSelectReel: (reel: SavedReel) => void;
  onGoToCapture: () => void;
  onSaveReelToDevice: (reel: SavedReel) => void;
  onExportReels: (reels: SavedReel[]) => Promise<void>;
  onMoveReels: (reelIds: string[], folderId: string) => Promise<void>;
  onDeleteReels: (reelIds: string[]) => Promise<void>;
}

function ReelThumbnail({ reel }: { reel: SavedReel }) {
  const thumbUrl = useMemo(() => {
    if (!reel.thumbnailBlob) return null;
    return URL.createObjectURL(reel.thumbnailBlob);
  }, [reel.thumbnailBlob]);

  useEffect(() => {
    return () => {
      if (thumbUrl) URL.revokeObjectURL(thumbUrl);
    };
  }, [thumbUrl]);

  return (
    <img
      src={thumbUrl || AUDIO_COVER_FALLBACK}
      alt={reel.title}
      referrerPolicy="no-referrer"
      className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
    />
  );
}

export function GalleryWorkspace({
  selectedFolderId,
  folders,
  reels,
  linkedDirectoryName,
  onSelectReel,
  onGoToCapture,
  onSaveReelToDevice,
  onExportReels,
  onMoveReels,
  onDeleteReels,
}: GalleryWorkspaceProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [platformFilter, setPlatformFilter] = useState<'all' | Platform>('all');
  const [formatFilter, setFormatFilter] = useState<'all' | MediaFormat>('all');
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkMoveTarget, setBulkMoveTarget] = useState<string>('unfiled');

  const activeFolder = folders.find((f) => f.id === selectedFolderId);
  const headingTitle =
    selectedFolderId === 'all'
      ? 'All Saved Reels'
      : selectedFolderId === 'unfiled'
      ? 'Unfiled Clips'
      : activeFolder?.name || 'Folder';

  const folderReels = useMemo(() => {
    return reels.filter((r) => {
      if (selectedFolderId === 'all') return true;
      if (selectedFolderId === 'unfiled') return !r.folderId || r.folderId === 'unfiled';
      return r.folderId === selectedFolderId;
    });
  }, [reels, selectedFolderId]);

  const filteredReels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return folderReels.filter((r) => {
      if (platformFilter !== 'all' && r.platform !== platformFilter) return false;
      if (formatFilter !== 'all' && r.format !== formatFilter) return false;
      if (q) {
        const matchesTitle = r.title.toLowerCase().includes(q);
        const matchesAuthor = r.author.toLowerCase().includes(q);
        if (!matchesTitle && !matchesAuthor) return false;
      }
      return true;
    });
  }, [folderReels, platformFilter, formatFilter, searchQuery]);

  const folderTotalBytes = folderReels.reduce((sum, r) => sum + (r.fileSizeBytes || 0), 0);

  useEffect(() => {
    setSelectedIds(new Set());
    setSelectionMode(false);
  }, [selectedFolderId]);

  const toggleSelectId = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectedReels = filteredReels.filter((r) => selectedIds.has(r.id));

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-white">{headingTitle}</h1>
          <p className="mt-1 text-xs text-slate-400">
            <span className="font-mono tabular-nums text-slate-200">{folderReels.length}</span> clip
            {folderReels.length === 1 ? '' : 's'}
            <span aria-hidden="true" className="mx-2">
              ·
            </span>
            <span className="font-mono tabular-nums text-slate-200">
              {formatBytes(folderTotalBytes)}
            </span>{' '}
            stored offline in local gallery
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {folderReels.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => {
                  setSelectionMode((v) => !v);
                  setSelectedIds(new Set());
                }}
                className={`min-h-10 rounded-lg border px-3.5 py-2 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  selectionMode
                    ? 'border-sky-400/50 bg-sky-400/12 text-sky-300'
                    : 'border-white/10 bg-[#12151C] text-slate-200 hover:bg-white/5'
                }`}
              >
                {selectionMode ? 'Done Selecting' : 'Select Clips'}
              </button>

              <button
                type="button"
                onClick={() => void onExportReels(folderReels)}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-sky-400 px-4 py-2 text-xs font-semibold text-slate-950 whitespace-nowrap shrink-0 transition-colors hover:bg-sky-300"
              >
                <FolderOutput className="h-4 w-4" />
                <span>
                  {linkedDirectoryName ? `Export to “${linkedDirectoryName}”` : 'Export Folder'}
                </span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Search & Filter Row */}
      <div className="flex flex-col gap-3 rounded-xl border border-white/8 bg-[#12151C] p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by title or creator..."
            className="min-h-9 w-full rounded-lg border border-white/10 bg-[#0A0C10] pl-9 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg bg-[#0A0C10] p-1 border border-white/8">
            {(['all', 'instagram', 'tiktok', 'youtube', 'x'] as const).map((plat) => (
              <button
                key={plat}
                type="button"
                onClick={() => setPlatformFilter(plat)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  platformFilter === plat
                    ? 'bg-[#191D26] text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {plat === 'all' ? 'All' : getPlatformLabel(plat).replace(' Reels', '').replace(' Shorts', '')}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter by format"
            value={formatFilter}
            onChange={(e) => setFormatFilter(e.target.value as 'all' | MediaFormat)}
            className="min-h-9 rounded-lg border border-white/10 bg-[#0A0C10] px-2.5 py-1.5 font-mono text-xs uppercase text-slate-200 focus:border-sky-400 focus:outline-none"
          >
            <option value="all">ALL FORMATS</option>
            <option value="mp4">MP4</option>
            <option value="webm">WEBM</option>
            <option value="mov">MOV</option>
            <option value="mp3">MP3</option>
            <option value="m4a">M4A</option>
          </select>
        </div>
      </div>

      {/* Multi-Select Bulk Action Bar */}
      {selectionMode && selectedIds.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-400/35 bg-[#111924] px-4 py-3">
          <span className="text-xs font-medium text-sky-200">
            <span className="font-mono tabular-nums">{selectedIds.size}</span> clip
            {selectedIds.size === 1 ? '' : 's'} selected
          </span>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Move selected clips to folder"
              value={bulkMoveTarget}
              onChange={(e) => setBulkMoveTarget(e.target.value)}
              className="min-h-9 rounded-lg border border-white/10 bg-[#0A0C10] px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none"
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
              onClick={async () => {
                await onMoveReels(Array.from(selectedIds), bulkMoveTarget);
                setSelectedIds(new Set());
                setSelectionMode(false);
              }}
              className="min-h-9 rounded-lg border border-white/10 bg-[#191D26] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10"
            >
              Move
            </button>
            <button
              type="button"
              onClick={() => void onExportReels(selectedReels)}
              className="min-h-9 rounded-lg bg-sky-400 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-300"
            >
              Export Selected
            </button>
            <button
              type="button"
              onClick={async () => {
                await onDeleteReels(Array.from(selectedIds));
                setSelectedIds(new Set());
                setSelectionMode(false);
              }}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-rose-500/20 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/30"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Delete</span>
            </button>
          </div>
        </div>
      )}

      {/* Gallery Grid or Empty State */}
      {filteredReels.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-white/10 bg-[#12151C]/50 px-6 py-20 text-center">
          <p className="text-sm font-medium text-slate-200">
            {folderReels.length === 0
              ? 'No videos saved in this folder yet'
              : 'No saved clips match your current filters'}
          </p>
          <p className="mt-1.5 max-w-md text-xs text-slate-400">
            {folderReels.length === 0
              ? 'Head to Capture & Queue to paste reel links and save high-quality clips directly into your local gallery.'
              : 'Clear your search query or switch platform and format filters.'}
          </p>
          {folderReels.length === 0 && (
            <button
              type="button"
              onClick={onGoToCapture}
              className="mt-5 inline-flex min-h-10 items-center rounded-lg bg-sky-400 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-300"
            >
              Capture First Reel
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filteredReels.map((reel) => {
            const isSelected = selectedIds.has(reel.id);
            const folderName = folders.find((f) => f.id === reel.folderId)?.name || 'Unfiled';

            return (
              <div
                key={reel.id}
                className={`group relative flex flex-col overflow-hidden rounded-xl border bg-[#12151C] transition-colors ${
                  isSelected ? 'border-sky-400' : 'border-white/8 hover:border-white/20'
                }`}
              >
                {/* Media Poster */}
                <button
                  type="button"
                  onClick={() => {
                    if (selectionMode) {
                      toggleSelectId(reel.id);
                    } else {
                      onSelectReel(reel);
                    }
                  }}
                  className="relative aspect-[9/12] w-full overflow-hidden bg-[#060709] text-left focus-visible:outline-2 focus-visible:outline-sky-400"
                >
                  <ReelThumbnail reel={reel} />
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent"
                  />

                  {selectionMode && (
                    <span className="absolute left-3 top-3 inline-flex h-7 w-7 items-center justify-center rounded-md bg-black/70 text-white">
                      {isSelected ? (
                        <CheckSquare className="h-4 w-4 text-sky-400" />
                      ) : (
                        <Square className="h-4 w-4 text-slate-300" />
                      )}
                    </span>
                  )}

                  {!selectionMode && (
                    <span className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity duration-150 group-hover:opacity-100">
                      <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-black/75 text-white backdrop-blur-sm">
                        <Play className="h-5 w-5 fill-current pl-0.5" />
                      </span>
                    </span>
                  )}

                  <div className="absolute inset-x-3 bottom-3 flex items-end justify-between gap-2">
                    <span className="text-xs font-medium text-slate-200 truncate">
                      {reel.author}
                    </span>
                    <span className="font-mono text-xs tabular-nums text-slate-200 shrink-0">
                      {formatDuration(reel.durationSec)}
                    </span>
                  </div>
                </button>

                {/* Crisp Unboxed Metadata Footer */}
                <div className="flex flex-1 flex-col justify-between gap-2.5 p-3.5">
                  <div>
                    <h3 className="line-clamp-2 text-sm font-medium text-white leading-snug">
                      {reel.title}
                    </h3>
                    <p className="mt-1.5 font-mono text-[11px] tabular-nums text-slate-400">
                      {reel.quality === 'audio' ? 'AUDIO' : reel.quality} ·{' '}
                      {reel.format.toUpperCase()} · {formatBytes(reel.fileSizeBytes)}
                    </p>
                  </div>

                  <div className="flex items-center justify-between border-t border-white/8 pt-2.5 text-xs text-slate-400">
                    <span className="truncate">
                      {getPlatformLabel(reel.platform)} · {folderName}
                    </span>
                    <button
                      type="button"
                      onClick={() => onSaveReelToDevice(reel)}
                      aria-label={`Download ${reel.title} to device`}
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
