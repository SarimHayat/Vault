import { Cpu, Download, Film, Folder, Inbox } from 'lucide-react';
import type { WorkspaceView } from '../types/reel';

export type DockDestination = 'capture' | 'gallery' | 'unfiled' | 'folders' | 'engine';

interface BottomDockProps {
  activeView: WorkspaceView;
  selectedFolderId: string;
  queueCount: number;
  unfiledCount: number;
  updateAvailable: boolean;
  onSelect: (destination: DockDestination) => void;
}

export function BottomDock({
  activeView,
  selectedFolderId,
  queueCount,
  unfiledCount,
  updateAvailable,
  onSelect,
}: BottomDockProps) {
  const items: Array<{
    id: DockDestination;
    label: string;
    icon: typeof Download;
    count?: number;
    hasAlert?: boolean;
    isActive: boolean;
  }> = [
    {
      id: 'capture',
      label: 'Capture',
      icon: Download,
      count: queueCount > 0 ? queueCount : undefined,
      isActive: activeView === 'capture',
    },
    {
      id: 'gallery',
      label: 'Gallery',
      icon: Film,
      isActive: activeView === 'gallery' && selectedFolderId !== 'unfiled',
    },
    {
      id: 'unfiled',
      label: 'Unfiled',
      icon: Inbox,
      count: unfiledCount > 0 ? unfiledCount : undefined,
      isActive: activeView === 'gallery' && selectedFolderId === 'unfiled',
    },
    {
      id: 'folders',
      label: 'Folders',
      icon: Folder,
      isActive: activeView === 'folders',
    },
    {
      id: 'engine',
      label: 'Engine',
      icon: Cpu,
      hasAlert: updateAvailable,
      isActive: activeView === 'engine',
    },
  ];

  return (
    <nav
      aria-label="Workspace dock navigation"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-white/12 bg-[#0A0C10]/45 backdrop-blur-xl backdrop-saturate-150 md:inset-x-auto md:bottom-5 md:left-1/2 md:-translate-x-1/2 md:rounded-2xl md:border md:border-white/14 md:bg-[#0E1117]/45 md:px-2 md:shadow-[0_12px_40px_rgba(0,0,0,0.45)]"
    >
      <div className="mx-auto grid h-16 max-w-lg grid-cols-5 items-center px-1 pb-[env(safe-area-inset-bottom)] md:h-15 md:min-w-[440px] md:gap-1 md:px-2 md:pb-0">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item.id)}
              aria-current={item.isActive ? 'page' : undefined}
              className={`group relative flex min-h-[44px] flex-col items-center justify-center gap-1 rounded-xl px-2 py-1.5 transition-all duration-150 active:scale-95 focus-visible:outline-2 focus-visible:outline-sky-400 ${
                item.isActive
                  ? 'text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <span className="relative inline-flex items-center justify-center">
                <Icon
                  className={`h-5 w-5 transition-transform duration-150 ${
                    item.isActive ? 'text-sky-400 scale-105' : 'group-hover:scale-105'
                  }`}
                  strokeWidth={item.isActive ? 2.25 : 1.75}
                />
                {typeof item.count === 'number' && (
                  <span className="absolute -right-2.5 -top-1.5 min-w-4 rounded-full bg-sky-400 px-1 text-center font-mono text-[9px] font-semibold leading-3.5 tabular-nums text-slate-950">
                    {item.count > 99 ? '99+' : item.count}
                  </span>
                )}
                {item.hasAlert && (
                  <span
                    aria-label="Update available"
                    className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-amber-400"
                  />
                )}
              </span>
              <span
                className={`text-[10px] leading-none whitespace-nowrap shrink-0 ${
                  item.isActive ? 'font-semibold text-white' : 'font-medium text-slate-400 group-hover:text-slate-200'
                }`}
              >
                {item.label}
              </span>
              {item.isActive && (
                <span
                  aria-hidden="true"
                  className="absolute bottom-1 h-0.5 w-4 rounded-full bg-sky-400 md:bottom-0.5"
                />
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
