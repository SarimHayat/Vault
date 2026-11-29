import type { WorkspaceView } from '../types/reel';

interface TopBarProps {
  activeView: WorkspaceView;
  onNavigate: (view: WorkspaceView) => void;
  onPrimaryAction: () => void;
}

const NAV_ITEMS: Array<{ id: WorkspaceView; label: string }> = [
  { id: 'capture', label: 'Capture' },
  { id: 'gallery', label: 'Local Gallery' },
  { id: 'folders', label: 'Folders' },
  { id: 'engine', label: 'Engine' },
];

export function TopBar({
  activeView,
  onNavigate,
  onPrimaryAction,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-8 border-b border-white/8 bg-[#0A0C10]/85 px-4 backdrop-blur-md sm:h-16 sm:px-6">
      {/* Zone 1: Single text element wordmark */}
      <div className="flex items-center shrink-0">
        <button
          type="button"
          onClick={() => onNavigate('capture')}
          className="font-display text-lg font-semibold tracking-tight text-white whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-400 rounded"
        >
          ReelVault
        </button>
      </div>

      {/* Zone 2: 4 concise single-line text nav links */}
      <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-7">
        {NAV_ITEMS.map((item) => {
          const isActive = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className={`relative py-1.5 text-sm font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 rounded ${
                isActive
                  ? 'text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              {item.label}
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 -bottom-[17px] h-0.5 bg-sky-400"
                />
              )}
            </button>
          );
        })}
      </nav>

      {/* Zone 3: 1 primary action */}
      <div className="flex items-center shrink-0">
        <button
          type="button"
          onClick={onPrimaryAction}
          className="inline-flex min-h-10 items-center justify-center rounded-lg bg-sky-400 px-4 py-2 text-xs font-semibold text-slate-950 whitespace-nowrap shrink-0 transition-colors hover:bg-sky-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
        >
          Paste URLs
        </button>
      </div>
    </header>
  );
}
