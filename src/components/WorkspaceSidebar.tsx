import {
  Check,
  Cpu,
  Download,
  Film,
  Folder,
  FolderPlus,
  HardDrive,
  Inbox,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { formatBytes } from '../lib/formatters';
import type { CustomFolder, EngineStatus, SavedReel, WorkspaceView } from '../types/reel';

interface WorkspaceSidebarProps {
  activeView: WorkspaceView;
  selectedFolderId: string;
  folders: CustomFolder[];
  reels: SavedReel[];
  queueCount: number;
  engineStatus: EngineStatus | null;
  linkedDirectoryName: string | null;
  onNavigate: (view: WorkspaceView) => void;
  onSelectFolder: (folderId: string) => void;
  onCreateFolder: (name: string) => Promise<void>;
  onRenameFolder: (folderId: string, name: string) => Promise<void>;
  onDeleteFolder: (folderId: string) => Promise<void>;
  onConnectDiskFolder: () => void;
  onSyncAllToDisk: () => void;
}

export function WorkspaceSidebar({
  activeView,
  selectedFolderId,
  folders,
  reels,
  queueCount,
  engineStatus,
  linkedDirectoryName,
  onNavigate,
  onSelectFolder,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
  onConnectDiskFolder,
  onSyncAllToDisk,
}: WorkspaceSidebarProps) {
  const [creating, setCreating] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [editingFolderId, setEditingFolderId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const totalBytes = reels.reduce((sum, r) => sum + (r.fileSizeBytes || 0), 0);
  const unfiledCount = reels.filter((r) => !r.folderId || r.folderId === 'unfiled').length;

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    await onCreateFolder(newFolderName.trim());
    setNewFolderName('');
    setCreating(false);
  };

  const handleRenameSubmit = async (e: React.FormEvent, folderId: string) => {
    e.preventDefault();
    if (!editingName.trim()) return;
    await onRenameFolder(folderId, editingName.trim());
    setEditingFolderId(null);
    setEditingName('');
  };

  const content = (
    <div className="flex h-full w-64 flex-col justify-between bg-[#12151C] border-r border-white/8">
      <div className="flex-1 overflow-y-auto p-4 space-y-6">
        {/* Primary Studio Views */}
        <div className="space-y-1">
          <p className="px-2.5 pb-1 text-xs font-medium text-slate-400">Workspace</p>
          <button
            type="button"
            onClick={() => {
              onNavigate('capture');
            }}
            className={`flex w-full min-h-10 items-center justify-between rounded-lg px-2.5 py-2 text-sm font-medium transition-colors ${
              activeView === 'capture'
                ? 'bg-sky-400/12 text-sky-300'
                : 'text-slate-300 hover:bg-white/5 hover:text-white'
            }`}
          >
            <span className="flex items-center gap-2.5 truncate">
              <Download className="h-4 w-4 shrink-0" />
              <span className="truncate">Capture &amp; Queue</span>
            </span>
            <span className="font-mono text-xs tabular-nums text-slate-400">{queueCount}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onSelectFolder('all');
              onNavigate('gallery');
            }}
            className={`flex w-full min-h-10 items-center justify-between rounded-lg px-2.5 py-2 text-sm font-medium transition-colors ${
              activeView === 'gallery' && selectedFolderId === 'all'
                ? 'bg-sky-400/12 text-sky-300'
                : 'text-slate-300 hover:bg-white/5 hover:text-white'
            }`}
          >
            <span className="flex items-center gap-2.5 truncate">
              <Film className="h-4 w-4 shrink-0" />
              <span className="truncate">All Saved Reels</span>
            </span>
            <span className="font-mono text-xs tabular-nums text-slate-400">{reels.length}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onSelectFolder('unfiled');
              onNavigate('gallery');
            }}
            className={`flex w-full min-h-10 items-center justify-between rounded-lg px-2.5 py-2 text-sm font-medium transition-colors ${
              activeView === 'gallery' && selectedFolderId === 'unfiled'
                ? 'bg-sky-400/12 text-sky-300'
                : 'text-slate-300 hover:bg-white/5 hover:text-white'
            }`}
          >
            <span className="flex items-center gap-2.5 truncate">
              <Inbox className="h-4 w-4 shrink-0" />
              <span className="truncate">Unfiled</span>
            </span>
            <span className="font-mono text-xs tabular-nums text-slate-400">{unfiledCount}</span>
          </button>
        </div>

        {/* Custom Folders */}
        <div className="space-y-2 border-t border-white/8 pt-4">
          <div className="flex items-center justify-between px-2.5">
            <span className="text-xs font-medium text-slate-400">Custom Folders</span>
            <button
              type="button"
              onClick={() => setCreating((v) => !v)}
              aria-label="Create custom folder"
              className="inline-flex h-7 items-center gap-1 rounded px-2 text-xs font-medium text-sky-400 transition-colors hover:bg-sky-400/10"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              <span>New</span>
            </button>
          </div>

          {creating && (
            <form onSubmit={handleCreateSubmit} className="px-1">
              <div className="flex items-center gap-1.5 rounded-lg border border-sky-400/40 bg-[#0A0C10] px-2.5 py-1.5">
                <input
                  type="text"
                  autoFocus
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder="Folder name..."
                  maxLength={48}
                  className="w-full bg-transparent text-xs text-white placeholder:text-slate-500 focus:outline-none"
                />
                <button
                  type="submit"
                  aria-label="Confirm create folder"
                  className="text-sky-400 hover:text-sky-300"
                >
                  <Check className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Cancel create folder"
                  onClick={() => {
                    setCreating(false);
                    setNewFolderName('');
                  }}
                  className="text-slate-400 hover:text-slate-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </form>
          )}

          <div className="space-y-1">
            {folders.length === 0 ? (
              <p className="px-2.5 py-2 text-xs text-slate-500">
                No custom folders yet. Create one to organize downloads.
              </p>
            ) : (
              folders.map((folder) => {
                const count = reels.filter((r) => r.folderId === folder.id).length;
                const isSelected = activeView === 'gallery' && selectedFolderId === folder.id;

                if (editingFolderId === folder.id) {
                  return (
                    <form
                      key={folder.id}
                      onSubmit={(e) => handleRenameSubmit(e, folder.id)}
                      className="px-1"
                    >
                      <div className="flex items-center gap-1.5 rounded-lg border border-sky-400/40 bg-[#0A0C10] px-2.5 py-1.5">
                        <input
                          type="text"
                          autoFocus
                          value={editingName}
                          onChange={(e) => setEditingName(e.target.value)}
                          maxLength={48}
                          className="w-full bg-transparent text-xs text-white focus:outline-none"
                        />
                        <button type="submit" aria-label="Save name" className="text-sky-400">
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label="Cancel rename"
                          onClick={() => setEditingFolderId(null)}
                          className="text-slate-400"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </form>
                  );
                }

                return (
                  <div key={folder.id} className="group relative flex items-center">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectFolder(folder.id);
                        onNavigate('gallery');
                      }}
                      className={`flex w-full min-h-10 items-center justify-between rounded-lg px-2.5 py-2 text-sm transition-colors ${
                        isSelected
                          ? 'bg-sky-400/12 font-medium text-sky-300'
                          : 'text-slate-300 hover:bg-white/5 hover:text-white'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0 pr-12">
                        <Folder className="h-4 w-4 shrink-0 text-slate-400" />
                        <span className="truncate">{folder.name}</span>
                      </span>
                      <span className="font-mono text-xs tabular-nums text-slate-400 group-hover:opacity-0">
                        {count}
                      </span>
                    </button>

                    <div className="absolute right-1.5 flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                      {confirmDeleteId === folder.id ? (
                        <button
                          type="button"
                          onClick={async () => {
                            await onDeleteFolder(folder.id);
                            setConfirmDeleteId(null);
                          }}
                          className="rounded bg-rose-500/20 px-2 py-1 text-[11px] font-medium text-rose-300 hover:bg-rose-500/30"
                        >
                          Delete
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            aria-label={`Rename ${folder.name}`}
                            onClick={() => {
                              setEditingFolderId(folder.id);
                              setEditingName(folder.name);
                            }}
                            className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-400 hover:bg-white/10 hover:text-white"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${folder.name}`}
                            onClick={() => setConfirmDeleteId(folder.id)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Local Gallery & Disk Export Footer */}
      <div className="border-t border-white/8 p-4 space-y-3">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5 text-slate-400">
              <HardDrive className="h-3.5 w-3.5" />
              Local Gallery
            </span>
            <span className="font-mono tabular-nums text-slate-200">{formatBytes(totalBytes)}</span>
          </div>
          <p className="text-[11px] text-slate-500">
            <span className="font-mono tabular-nums">{reels.length}</span> saved clip
            {reels.length === 1 ? '' : 's'} stored in browser vault
          </p>
        </div>

        <div className="space-y-1.5">
          {linkedDirectoryName ? (
            <button
              type="button"
              onClick={onSyncAllToDisk}
              disabled={reels.length === 0}
              className="flex w-full min-h-9 items-center justify-center gap-2 rounded-lg border border-white/10 bg-[#191D26] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10 disabled:opacity-50"
            >
              Sync to “{linkedDirectoryName}”
            </button>
          ) : (
            <button
              type="button"
              onClick={onConnectDiskFolder}
              className="flex w-full min-h-9 items-center justify-center gap-2 rounded-lg border border-white/10 bg-[#191D26] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10"
            >
              Connect Disk Folder
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            onNavigate('engine');
          }}
          className="flex w-full items-center justify-between border-t border-white/8 pt-3 text-left text-xs text-slate-400 transition-colors hover:text-slate-200"
        >
          <span className="flex items-center gap-1.5">
            <Cpu className="h-3.5 w-3.5" />
            <span>Engine</span>
          </span>
          <span className="font-mono tabular-nums">
            {engineStatus?.currentVersion || 'Not installed'}
            {engineStatus?.updateAvailable ? ' · Update' : ''}
          </span>
        </button>
      </div>
    </div>
  );

  return <aside className="hidden lg:block shrink-0">{content}</aside>;
}
