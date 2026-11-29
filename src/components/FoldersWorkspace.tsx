import { Check, Folder, FolderOutput, FolderPlus, Pencil, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { formatBytes, formatShortDate } from '../lib/formatters';
import type { CustomFolder, SavedReel } from '../types/reel';

interface FoldersWorkspaceProps {
  folders: CustomFolder[];
  reels: SavedReel[];
  linkedDirectoryName: string | null;
  onCreateFolder: (name: string) => Promise<CustomFolder>;
  onRenameFolder: (folderId: string, name: string) => Promise<void>;
  onDeleteFolder: (folderId: string) => Promise<void>;
  onOpenFolder: (folderId: string) => void;
  onExportFolder: (reels: SavedReel[]) => Promise<void>;
  onConnectDiskFolder: () => void;
}

export function FoldersWorkspace({
  folders,
  reels,
  linkedDirectoryName,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
  onOpenFolder,
  onExportFolder,
  onConnectDiskFolder,
}: FoldersWorkspaceProps) {
  const [newName, setNewName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    await onCreateFolder(newName.trim());
    setNewName('');
  };

  const unfiledReels = reels.filter((r) => !r.folderId || r.folderId === 'unfiled');
  const unfiledBytes = unfiledReels.reduce((sum, r) => sum + (r.fileSizeBytes || 0), 0);

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-white">Custom Folders</h1>
          <p className="mt-1 text-sm text-slate-400">
            Organize downloaded reels into dedicated collections and export folders directly to your device disk.
          </p>
        </div>

        <button
          type="button"
          onClick={onConnectDiskFolder}
          className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-white/10 bg-[#12151C] px-4 py-2 text-xs font-medium text-slate-200 whitespace-nowrap shrink-0 hover:bg-white/5"
        >
          <FolderOutput className="h-4 w-4 text-sky-400" />
          <span>
            {linkedDirectoryName
              ? `Linked: ${linkedDirectoryName}`
              : 'Link Disk Export Directory'}
          </span>
        </button>
      </div>

      {/* Create New Folder Form */}
      <form
        onSubmit={handleCreate}
        className="flex flex-col gap-3 rounded-xl border border-white/8 bg-[#12151C] p-4 sm:flex-row sm:items-center"
      >
        <input
          type="text"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          maxLength={48}
          placeholder="Create a custom folder (e.g. Sound Design, Motion Refs, Travel Reels)..."
          className="min-h-10 flex-1 rounded-lg border border-white/10 bg-[#0A0C10] px-3.5 text-sm text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
        />
        <button
          type="submit"
          disabled={!newName.trim()}
          className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-sky-400 px-4 py-2 text-xs font-semibold text-slate-950 whitespace-nowrap shrink-0 transition-colors hover:bg-sky-300 disabled:opacity-45"
        >
          <FolderPlus className="h-4 w-4" />
          <span>Create Folder</span>
        </button>
      </form>

      {/* Folder Cards Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {/* Default Unfiled Card */}
        <div className="flex flex-col justify-between rounded-xl border border-white/8 bg-[#12151C] p-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <Folder className="h-5 w-5 text-slate-400" />
                <h2 className="text-base font-semibold text-white">Unfiled</h2>
              </div>
              <span className="font-mono text-xs tabular-nums text-slate-400">Default</span>
            </div>
            <p className="mt-3 font-mono text-xs tabular-nums text-slate-400">
              {unfiledReels.length} clip{unfiledReels.length === 1 ? '' : 's'} ·{' '}
              {formatBytes(unfiledBytes)}
            </p>
          </div>

          <div className="mt-5 flex items-center gap-2 border-t border-white/8 pt-4">
            <button
              type="button"
              onClick={() => onOpenFolder('unfiled')}
              className="flex-1 min-h-9 rounded-lg border border-white/10 bg-[#191D26] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10"
            >
              Open Folder
            </button>
            <button
              type="button"
              disabled={unfiledReels.length === 0}
              onClick={() => void onExportFolder(unfiledReels)}
              aria-label="Export Unfiled clips"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 text-slate-300 hover:bg-white/5 disabled:opacity-40"
            >
              <FolderOutput className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* User Custom Folders */}
        {folders.map((folder) => {
          const folderReels = reels.filter((r) => r.folderId === folder.id);
          const totalBytes = folderReels.reduce((sum, r) => sum + (r.fileSizeBytes || 0), 0);

          return (
            <div
              key={folder.id}
              className="flex flex-col justify-between rounded-xl border border-white/8 bg-[#12151C] p-5"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  {editingId === folder.id ? (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!editingName.trim()) return;
                        await onRenameFolder(folder.id, editingName.trim());
                        setEditingId(null);
                      }}
                      className="flex flex-1 items-center gap-1.5"
                    >
                      <input
                        type="text"
                        autoFocus
                        value={editingName}
                        onChange={(e) => setEditingName(e.target.value)}
                        maxLength={48}
                        className="min-h-8 flex-1 rounded border border-sky-400/50 bg-[#0A0C10] px-2.5 text-sm text-white focus:outline-none"
                      />
                      <button type="submit" aria-label="Confirm rename" className="text-sky-400 p-1">
                        <Check className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        aria-label="Cancel rename"
                        onClick={() => setEditingId(null)}
                        className="text-slate-400 p-1"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </form>
                  ) : (
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Folder className="h-5 w-5 shrink-0 text-sky-400" />
                      <h2 className="truncate text-base font-semibold text-white">{folder.name}</h2>
                    </div>
                  )}

                  {editingId !== folder.id && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        aria-label={`Rename ${folder.name}`}
                        onClick={() => {
                          setEditingId(folder.id);
                          setEditingName(folder.name);
                        }}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-white/5 hover:text-white"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${folder.name}`}
                        onClick={() =>
                          setConfirmDeleteId((cur) => (cur === folder.id ? null : folder.id))
                        }
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-500/10 hover:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                <p className="mt-3 font-mono text-xs tabular-nums text-slate-400">
                  {folderReels.length} clip{folderReels.length === 1 ? '' : 's'} ·{' '}
                  {formatBytes(totalBytes)} · Created {formatShortDate(folder.createdAt)}
                </p>

                {confirmDeleteId === folder.id && (
                  <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                    <span>Clips move to Unfiled</span>
                    <button
                      type="button"
                      onClick={async () => {
                        await onDeleteFolder(folder.id);
                        setConfirmDeleteId(null);
                      }}
                      className="font-semibold text-rose-300 hover:underline"
                    >
                      Confirm Delete
                    </button>
                  </div>
                )}
              </div>

              <div className="mt-5 flex items-center gap-2 border-t border-white/8 pt-4">
                <button
                  type="button"
                  onClick={() => onOpenFolder(folder.id)}
                  className="flex-1 min-h-9 rounded-lg border border-white/10 bg-[#191D26] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10"
                >
                  Open Folder
                </button>
                <button
                  type="button"
                  disabled={folderReels.length === 0}
                  onClick={() => void onExportFolder(folderReels)}
                  aria-label={`Export ${folder.name}`}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 text-slate-300 hover:bg-white/5 disabled:opacity-40"
                >
                  <FolderOutput className="h-4 w-4" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
