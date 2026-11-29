import {
  AlertCircle,
  ArrowUpCircle,
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Loader2,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { useState } from 'react';
import { formatShortDate } from '../lib/formatters';
import type { EngineStatus } from '../types/reel';

interface EngineWorkspaceProps {
  status: EngineStatus | null;
  checking: boolean;
  updating: boolean;
  autoCheckEnabled: boolean;
  onToggleAutoCheck: (enabled: boolean) => void;
  onCheckUpdates: () => void;
  onUpdateEngine: () => void;
  onSaveCookies: (cookiesText: string) => Promise<void>;
  onClearCookies: () => Promise<void>;
}

const SUPPORTED_EXTRACTORS = [
  {
    platform: 'Instagram Reels',
    formats: 'MP4, WebM, MOV, MP3, M4A',
    maxQuality: '1080p / Source HD',
  },
  {
    platform: 'TikTok',
    formats: 'MP4 (watermark-free stream), WebM, MP3',
    maxQuality: '1080p / Source HD',
  },
  {
    platform: 'YouTube Shorts',
    formats: 'MP4 (H.264/AAC), WebM, MOV, MP3, M4A',
    maxQuality: '2160p 4K',
  },
  {
    platform: 'X (Twitter Video)',
    formats: 'MP4, MOV, MP3',
    maxQuality: '1080p Full HD',
  },
];

export function EngineWorkspace({
  status,
  checking,
  updating,
  autoCheckEnabled,
  onToggleAutoCheck,
  onCheckUpdates,
  onUpdateEngine,
  onSaveCookies,
  onClearCookies,
}: EngineWorkspaceProps) {
  const [cookiesInput, setCookiesInput] = useState('');
  const [savingCookies, setSavingCookies] = useState(false);
  const [cookiesError, setCookiesError] = useState<string | null>(null);

  const handleSaveCookiesSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCookiesError(null);
    setSavingCookies(true);
    try {
      await onSaveCookies(cookiesInput);
      setCookiesInput('');
    } catch (err) {
      setCookiesError(err instanceof Error ? err.message : 'Unable to save cookies.');
    } finally {
      setSavingCookies(false);
    }
  };

  const handleCookieFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCookiesError(null);
    try {
      const text = await file.text();
      setCookiesInput(text);
    } catch {
      setCookiesError('Unable to read selected cookie file.');
    }
    e.target.value = '';
  };

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 p-4 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-white">Download Engine</h1>
          <p className="mt-1 text-sm text-slate-400">
            Manage the extraction binary and FFmpeg remuxer to maintain compatibility as social platforms rotate stream signatures.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={checking || updating}
            onClick={onCheckUpdates}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-white/10 bg-[#12151C] px-4 py-2 text-xs font-medium text-slate-200 whitespace-nowrap shrink-0 transition-colors hover:bg-white/5 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} />
            <span>{checking ? 'Checking...' : 'Check for Updates'}</span>
          </button>

          <button
            type="button"
            disabled={updating}
            onClick={onUpdateEngine}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-sky-400 px-4 py-2 text-xs font-semibold text-slate-950 whitespace-nowrap shrink-0 transition-colors hover:bg-sky-300 disabled:opacity-50"
          >
            {updating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ArrowUpCircle className="h-3.5 w-3.5" />
            )}
            <span>
              {updating
                ? 'Updating Engine...'
                : status?.updateAvailable
                ? 'Update to Latest'
                : 'Re-verify Engine'}
            </span>
          </button>
        </div>
      </div>

      {/* Engine Metrics Grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-white/8 bg-[#12151C] p-5">
          <p className="text-xs text-slate-400">Installed Engine</p>
          <p className="mt-2 font-mono text-lg font-semibold tabular-nums text-white">
            {status?.currentVersion || 'Not installed'}
          </p>
          <div className="mt-3 flex items-center gap-1.5 text-xs">
            {status?.installed ? (
              status.updateAvailable ? (
                <>
                  <ArrowUpCircle className="h-3.5 w-3.5 text-amber-400" />
                  <span className="text-amber-300">Newer version available</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                  <span className="text-emerald-300">Up to date</span>
                </>
              )
            ) : (
              <>
                <AlertCircle className="h-3.5 w-3.5 text-amber-400" />
                <span className="text-amber-300">Ready to install</span>
              </>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-white/8 bg-[#12151C] p-5">
          <p className="text-xs text-slate-400">Latest Upstream Release</p>
          <p className="mt-2 font-mono text-lg font-semibold tabular-nums text-white">
            {status?.latestVersion || 'Checking...'}
          </p>
          <p className="mt-3 text-xs text-slate-400">
            Published {formatShortDate(status?.releaseDate)}
          </p>
        </div>

        <div className="rounded-xl border border-white/8 bg-[#12151C] p-5">
          <p className="text-xs text-slate-400">FFmpeg Media Remuxer</p>
          <p className="mt-2 font-mono text-lg font-semibold tabular-nums text-white">
            {status?.ffmpegVersion || (status?.ffmpegAvailable ? 'Available' : 'Unavailable')}
          </p>
          <div className="mt-3 flex items-center gap-1.5 text-xs">
            {status?.ffmpegAvailable ? (
              <>
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                <span className="text-slate-300">MP4, WebM, MOV, MP3 ready</span>
              </>
            ) : (
              <>
                <AlertCircle className="h-3.5 w-3.5 text-rose-400" />
                <span className="text-rose-300">FFmpeg missing</span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Auto-Check Preference */}
      <div className="flex items-center justify-between gap-4 rounded-xl border border-white/8 bg-[#12151C] p-5">
        <div>
          <h2 className="text-sm font-semibold text-white">Automatic Update Check on Launch</h2>
          <p className="mt-1 text-xs text-slate-400">
            Checks the upstream release feed automatically when opening ReelVault and prompts you with a one-click update banner.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={autoCheckEnabled}
          onClick={() => onToggleAutoCheck(!autoCheckEnabled)}
          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
            autoCheckEnabled ? 'bg-sky-400' : 'bg-white/15'
          }`}
        >
          <span
            className={`inline-block h-4 w-4 transform rounded-full bg-slate-950 transition-transform ${
              autoCheckEnabled ? 'translate-x-6' : 'translate-x-1'
            }`}
          />
        </button>
      </div>

      {/* Session Cookies (for Cloud YouTube / Bot-Check Bypass) */}
      <div className="rounded-xl border border-white/8 bg-[#12151C] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-sky-400" />
              <h2 className="text-sm font-semibold text-white">Session Cookies (cookies.txt)</h2>
            </div>
            <p className="text-xs text-slate-400 max-w-2xl">
              Cloud server IPs often trigger YouTube&apos;s bot verification check. Export your browser cookies in Netscape{' '}
              <span className="font-mono text-slate-300">cookies.txt</span> format to authenticate YouTube Shorts or private/age-restricted reels on the server.
            </p>
          </div>

          <div className="flex items-center gap-2 text-xs">
            {status?.hasCookies ? (
              <span className="flex items-center gap-1.5 text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>
                  <span className="font-mono tabular-nums">{status.cookieCount || 0}</span> cookies loaded
                </span>
              </span>
            ) : (
              <span className="text-slate-500">No session cookies configured</span>
            )}
          </div>
        </div>

        <form onSubmit={handleSaveCookiesSubmit} className="space-y-3">
          <textarea
            rows={4}
            value={cookiesInput}
            onChange={(e) => {
              setCookiesInput(e.target.value);
              if (cookiesError) setCookiesError(null);
            }}
            placeholder="# Netscape HTTP Cookie File&#10;.youtube.com	TRUE	/	TRUE	1799999999	SAPISID	..."
            className="w-full resize-y rounded-lg border border-white/10 bg-[#0A0C10] px-3.5 py-2.5 font-mono text-xs text-slate-200 placeholder:text-slate-600 focus:border-sky-400 focus:outline-none"
          />

          {cookiesError && (
            <p className="flex items-center gap-1.5 text-xs text-rose-400">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span>{cookiesError}</span>
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border border-white/10 bg-[#191D26] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10">
              <Upload className="h-3.5 w-3.5" />
              <span>Load cookies.txt File</span>
              <input
                type="file"
                accept=".txt,text/plain"
                onChange={handleCookieFileUpload}
                className="sr-only"
              />
            </label>

            <div className="flex items-center gap-2">
              {status?.hasCookies && (
                <button
                  type="button"
                  onClick={() => void onClearCookies()}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/20"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Clear Cookies</span>
                </button>
              )}
              <button
                type="submit"
                disabled={!cookiesInput.trim() || savingCookies}
                className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-sky-400 px-4 py-1.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-300 disabled:opacity-45"
              >
                {savingCookies && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Save Session Cookies</span>
              </button>
            </div>
          </div>
        </form>
      </div>

      {/* Upstream Release Notes */}
      <div className="rounded-xl border border-white/8 bg-[#12151C] p-5 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-white">Release Notes</h2>
          {status?.releaseUrl && (
            <a
              href={status.releaseUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-xs text-sky-400 hover:text-sky-300"
            >
              <span>View upstream release</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>
        <pre className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-lg border border-white/8 bg-[#0A0C10] p-4 font-mono text-xs leading-relaxed text-slate-300">
          {status?.releaseNotes || 'Release notes will appear after checking the upstream release feed.'}
        </pre>
        {status?.lastCheckedAt && (
          <p className="text-xs text-slate-500">
            Last checked: <span className="font-mono tabular-nums">{new Date(status.lastCheckedAt).toLocaleString()}</span>
            {status.lastUpdatedAt && (
              <>
                {' · '}Last updated:{' '}
                <span className="font-mono tabular-nums">
                  {new Date(status.lastUpdatedAt).toLocaleString()}
                </span>
              </>
            )}
          </p>
        )}
        {status?.error && (
          <p className="text-xs text-rose-400">{status.error}</p>
        )}
      </div>

      {/* Supported Platforms Matrix */}
      <div className="overflow-hidden rounded-xl border border-white/8 bg-[#12151C]">
        <div className="border-b border-white/8 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-white">Supported Platform Extractors</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-white/8 text-slate-400">
                <th className="px-5 py-3 font-medium">Platform</th>
                <th className="px-5 py-3 font-medium">Supported Formats</th>
                <th className="px-5 py-3 text-right font-medium">Max Resolution</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/8">
              {SUPPORTED_EXTRACTORS.map((row) => (
                <tr key={row.platform} className="hover:bg-white/[0.02]">
                  <td className="px-5 py-3 font-medium text-slate-200">{row.platform}</td>
                  <td className="px-5 py-3 font-mono text-slate-400">{row.formats}</td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-200">
                    {row.maxQuality}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
