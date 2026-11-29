import { ArrowUpCircle, Loader2, X } from 'lucide-react';
import type { EngineStatus } from '../types/reel';

interface EngineUpdateBannerProps {
  status: EngineStatus | null;
  updating: boolean;
  dismissed: boolean;
  onUpdate: () => void;
  onDismiss: () => void;
  onViewNotes: () => void;
}

export function EngineUpdateBanner({
  status,
  updating,
  dismissed,
  onUpdate,
  onDismiss,
  onViewNotes,
}: EngineUpdateBannerProps) {
  if (!status || !status.updateAvailable || dismissed) {
    return null;
  }

  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-500/25 bg-[#16140E] px-4 py-2.5 text-sm sm:px-6"
    >
      <div className="flex items-center gap-3 min-w-0">
        <ArrowUpCircle className="h-4 w-4 shrink-0 text-amber-400" />
        <p className="text-slate-200 truncate">
          {status.installed ? (
            <>
              Download engine update available:{' '}
              <span className="font-mono tabular-nums text-slate-400">
                {status.currentVersion}
              </span>{' '}
              <span aria-hidden="true" className="text-slate-500">
                →
              </span>{' '}
              <span className="font-mono tabular-nums font-medium text-amber-300">
                {status.latestVersion}
              </span>
            </>
          ) : (
            <>
              Download engine ready to initialize:{' '}
              <span className="font-mono tabular-nums font-medium text-amber-300">
                {status.latestVersion || 'Latest Release'}
              </span>
            </>
          )}
        </p>
        <button
          type="button"
          onClick={onViewNotes}
          className="hidden sm:inline-block text-xs font-medium text-slate-400 underline underline-offset-4 hover:text-slate-200 whitespace-nowrap shrink-0"
        >
          Release notes
        </button>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          disabled={updating}
          onClick={onUpdate}
          className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-sky-400 px-3.5 py-1.5 text-xs font-semibold text-slate-950 whitespace-nowrap shrink-0 transition-colors hover:bg-sky-300 disabled:opacity-60"
        >
          {updating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {updating ? 'Updating Engine...' : status.installed ? 'Update Engine' : 'Install Engine'}
        </button>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss update notification"
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/5 hover:text-slate-200"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
