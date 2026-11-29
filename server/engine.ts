import { execFile, spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type {
  DownloadJobEvent,
  EngineStatus,
  InspectedReel,
  MediaFormat,
  Platform,
  QualityOption,
  VideoQuality,
} from '../src/types/reel.ts';
import { resolveConfinedPath, sanitizeFilename, validateMediaUrl } from './security.ts';

const execFileAsync = promisify(execFile);

const ENGINE_DIR = path.resolve(process.cwd(), '.engine');
const ENGINE_BINARY_PATH = resolveConfinedPath(ENGINE_DIR, 'yt-dlp');
const ENGINE_STAGING_PATH = resolveConfinedPath(ENGINE_DIR, 'yt-dlp.staging');
const ENGINE_META_PATH = resolveConfinedPath(ENGINE_DIR, 'engine-meta.json');
const ENGINE_COOKIES_PATH = resolveConfinedPath(ENGINE_DIR, 'cookies.txt');
const TEMP_ROOT_DIR = path.resolve(process.cwd(), '.tmp-downloads');

const GITHUB_RELEASE_API = 'https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest';
const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function getPythonCommand(): string {
  if (process.env.PYTHON_BIN) return process.env.PYTHON_BIN;
  return process.platform === 'win32' ? 'python' : 'python3';
}

interface EngineMetaFile {
  lastCheckedAt: string | null;
  lastUpdatedAt: string | null;
  latestVersion: string | null;
  releaseNotes: string;
  releaseDate: string | null;
  releaseUrl: string | null;
  downloadUrl: string | null;
}

interface InternalJob {
  id: string;
  jobDir: string;
  status: DownloadJobEvent['status'];
  progressPct: number;
  stageLabel: string;
  speedLabel?: string;
  etaLabel?: string;
  filePath?: string;
  fileName?: string;
  fileSizeBytes?: number;
  mimeType?: string;
  errorMessage?: string;
  createdAt: number;
  child?: ChildProcess;
  listeners: Set<(event: DownloadJobEvent) => void>;
}

const MAX_ACTIVE_JOBS = Math.max(1, Number.parseInt(process.env.MAX_CONCURRENT_JOBS || '3', 10) || 3);
const FINISHED_JOB_TTL_MS = 15 * 60 * 1000; // finished/failed but never fetched
const ABSOLUTE_JOB_TTL_MS = 2 * 60 * 60 * 1000; // hard cap, even for running jobs

export class TooManyJobsError extends Error {
  constructor(max: number) {
    super(`Too many downloads running (max ${max}). Try again in a few seconds.`);
    this.name = 'TooManyJobsError';
  }
}

const activeJobs = new Map<string, InternalJob>();
let pendingStarts = 0;
let isUpdatingEngine = false;
let lastReleaseFetchMs = 0;

function compareEngineVersions(a: string | null, b: string | null): number {
  if (!a && !b) return 0;
  if (!a) return -1;
  if (!b) return 1;
  const partsA = a.replace(/^v/i, '').split('.').map((n) => Number.parseInt(n, 10) || 0);
  const partsB = b.replace(/^v/i, '').split('.').map((n) => Number.parseInt(n, 10) || 0);
  const maxLen = Math.max(partsA.length, partsB.length);
  for (let i = 0; i < maxLen; i++) {
    const va = partsA[i] ?? 0;
    const vb = partsB[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

async function fileExists(targetPath: string): Promise<boolean> {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function readEngineMeta(): Promise<EngineMetaFile> {
  try {
    const raw = await fs.readFile(ENGINE_META_PATH, 'utf8');
    return JSON.parse(raw) as EngineMetaFile;
  } catch {
    return {
      lastCheckedAt: null,
      lastUpdatedAt: null,
      latestVersion: null,
      releaseNotes: '',
      releaseDate: null,
      releaseUrl: null,
      downloadUrl: null,
    };
  }
}

async function writeEngineMeta(meta: EngineMetaFile): Promise<void> {
  await fs.mkdir(ENGINE_DIR, { recursive: true });
  await fs.writeFile(ENGINE_META_PATH, JSON.stringify(meta, null, 2), 'utf8');
}

async function getInstalledEngineVersion(): Promise<string | null> {
  if (!(await fileExists(ENGINE_BINARY_PATH))) {
    return null;
  }
  try {
    const { stdout } = await execFileAsync(getPythonCommand(), [ENGINE_BINARY_PATH, '--version'], {
      timeout: 8000,
    });
    return stdout.trim() || null;
  } catch {
    return null;
  }
}

async function getFfmpegStatus(): Promise<{ available: boolean; version: string | null }> {
  try {
    const { stdout } = await execFileAsync('ffmpeg', ['-version'], { timeout: 5000 });
    const firstLine = stdout.split('\n')[0] || '';
    const match = firstLine.match(/ffmpeg version\s+([^\s]+)/i);
    return {
      available: true,
      version: match ? match[1] : 'installed',
    };
  } catch {
    return { available: false, version: null };
  }
}

async function fetchLatestUpstreamRelease(force = false): Promise<EngineMetaFile> {
  const existing = await readEngineMeta();
  const now = Date.now();
  if (!force && existing.latestVersion && now - lastReleaseFetchMs < 10 * 60 * 1000) {
    return existing;
  }

  const response = await fetch(GITHUB_RELEASE_API, {
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'ReelVault-Engine-Updater/1.0',
    },
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    throw new Error(`Upstream release check returned HTTP ${response.status}`);
  }

  const data = (await response.json()) as {
    tag_name?: string;
    published_at?: string;
    html_url?: string;
    body?: string;
    assets?: Array<{ name?: string; browser_download_url?: string }>;
  };

  const binaryAsset = (data.assets || []).find((a) => a.name === 'yt-dlp');
  const rawBody = (data.body || '').trim();
  const compactNotes = rawBody
    .replace(/\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)/g, '')
    .replace(/<[^>]+>/g, '')
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => {
      const trimmed = line.trim();
      return (
        trimmed.length > 0 &&
        !trimmed.startsWith('---') &&
        !trimmed.startsWith('#### A description') &&
        !trimmed.startsWith('The zipimport Unix')
      );
    })
    .slice(0, 18)
    .join('\n');

  const updated: EngineMetaFile = {
    lastCheckedAt: new Date().toISOString(),
    lastUpdatedAt: existing.lastUpdatedAt,
    latestVersion: data.tag_name || existing.latestVersion,
    releaseNotes: compactNotes || 'Latest extractor compatibility improvements and performance fixes.',
    releaseDate: data.published_at || existing.releaseDate,
    releaseUrl: data.html_url || existing.releaseUrl,
    downloadUrl:
      binaryAsset?.browser_download_url ||
      'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp',
  };

  lastReleaseFetchMs = now;
  await writeEngineMeta(updated);
  return updated;
}

async function getCookiesStatus(): Promise<{ hasCookies: boolean; cookieCount: number }> {
  try {
    const raw = await fs.readFile(ENGINE_COOKIES_PATH, 'utf8');
    const lines = raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith('#'));
    return { hasCookies: lines.length > 0, cookieCount: lines.length };
  } catch {
    return { hasCookies: false, cookieCount: 0 };
  }
}

export async function saveEngineCookies(rawContent: string): Promise<{ hasCookies: boolean; cookieCount: number }> {
  const cleaned = rawContent.replace(/\0/g, '').trim();
  if (!cleaned) {
    throw new Error('Cookie file content is empty.');
  }
  if (Buffer.byteLength(cleaned, 'utf8') > 512 * 1024) {
    throw new Error('Cookie file exceeds 512 KB limit.');
  }
  const dataLines = cleaned
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));

  if (dataLines.length === 0 || !dataLines.some((l) => l.includes('\t'))) {
    throw new Error('Invalid Netscape cookies.txt format. Export cookies in Netscape format.');
  }

  await fs.mkdir(ENGINE_DIR, { recursive: true });
  await fs.writeFile(ENGINE_COOKIES_PATH, `${cleaned}\n`, { mode: 0o600 });
  return { hasCookies: true, cookieCount: dataLines.length };
}

export async function clearEngineCookies(): Promise<void> {
  await fs.rm(ENGINE_COOKIES_PATH, { force: true });
}

export async function getEngineStatus(forceCheck = false): Promise<EngineStatus> {
  await fs.mkdir(ENGINE_DIR, { recursive: true });
  const [currentVersion, ffmpeg, cookies] = await Promise.all([
    getInstalledEngineVersion(),
    getFfmpegStatus(),
    getCookiesStatus(),
  ]);

  let meta = await readEngineMeta();
  let error: string | null = null;

  try {
    meta = await fetchLatestUpstreamRelease(forceCheck);
  } catch (err) {
    error = err instanceof Error ? err.message : 'Unable to check upstream engine releases.';
  }

  const installed = Boolean(currentVersion);
  const updateAvailable =
    !installed ||
    (Boolean(meta.latestVersion) && compareEngineVersions(meta.latestVersion, currentVersion) > 0);

  return {
    installed,
    currentVersion,
    latestVersion: meta.latestVersion,
    updateAvailable,
    releaseNotes: meta.releaseNotes,
    releaseDate: meta.releaseDate,
    releaseUrl: meta.releaseUrl,
    ffmpegAvailable: ffmpeg.available,
    ffmpegVersion: ffmpeg.version,
    lastCheckedAt: meta.lastCheckedAt,
    lastUpdatedAt: meta.lastUpdatedAt,
    updating: isUpdatingEngine,
    error,
    hasCookies: cookies.hasCookies,
    cookieCount: cookies.cookieCount,
  };
}

export async function updateDownloadEngine(): Promise<EngineStatus> {
  if (isUpdatingEngine) {
    throw new Error('An engine update is already in progress.');
  }

  isUpdatingEngine = true;
  try {
    await fs.mkdir(ENGINE_DIR, { recursive: true });
    const meta = await fetchLatestUpstreamRelease(true);
    const downloadUrl =
      meta.downloadUrl || 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp';

    const parsedUrl = new URL(downloadUrl);
    if (
      parsedUrl.protocol !== 'https:' ||
      (parsedUrl.hostname !== 'github.com' &&
        !parsedUrl.hostname.endsWith('.github.com') &&
        !parsedUrl.hostname.endsWith('.githubusercontent.com'))
    ) {
      throw new Error('Untrusted engine release download host.');
    }

    const res = await fetch(downloadUrl, {
      headers: { 'User-Agent': 'ReelVault-Engine-Updater/1.0' },
      signal: AbortSignal.timeout(45000),
    });

    if (!res.ok) {
      throw new Error(`Failed to download engine release (HTTP ${res.status}).`);
    }

    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.byteLength < 500_000) {
      throw new Error('Downloaded engine artifact appears incomplete.');
    }

    await fs.writeFile(ENGINE_STAGING_PATH, buffer, { mode: 0o755 });

    // Verify staged binary executes cleanly before replacing live engine
    const { stdout } = await execFileAsync(getPythonCommand(), [ENGINE_STAGING_PATH, '--version'], {
      timeout: 10000,
    });
    const verifiedVersion = stdout.trim();
    if (!verifiedVersion) {
      throw new Error('Engine binary verification failed.');
    }

    await fs.rename(ENGINE_STAGING_PATH, ENGINE_BINARY_PATH);
    await fs.chmod(ENGINE_BINARY_PATH, 0o755);

    const nextMeta: EngineMetaFile = {
      ...meta,
      latestVersion: meta.latestVersion || verifiedVersion,
      lastCheckedAt: new Date().toISOString(),
      lastUpdatedAt: new Date().toISOString(),
    };
    await writeEngineMeta(nextMeta);

    return await getEngineStatus(false);
  } finally {
    isUpdatingEngine = false;
    await fs.rm(ENGINE_STAGING_PATH, { force: true }).catch(() => {});
  }
}

export async function ensureEngineReady(): Promise<void> {
  const version = await getInstalledEngineVersion();
  if (!version) {
    await updateDownloadEngine();
  }
}

export function detectPlatformFromUrl(rawUrl: string): Platform {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    if (host.includes('instagram.com') || host.includes('instagr.am')) return 'instagram';
    if (host.includes('tiktok.com')) return 'tiktok';
    if (host.includes('youtube.com') || host.includes('youtu.be')) return 'youtube';
    if (host === 'x.com' || host.endsWith('.x.com') || host.includes('twitter.com') || host === 't.co') {
      return 'x';
    }
    return 'web';
  } catch {
    return 'web';
  }
}

interface YtDlpFormat {
  height?: number;
  width?: number;
  vcodec?: string;
  acodec?: string;
  filesize?: number;
  filesize_approx?: number;
  tbr?: number;
}

interface YtDlpInfo {
  id?: string;
  title?: string;
  uploader?: string;
  uploader_id?: string;
  channel?: string;
  creator?: string;
  duration?: number;
  width?: number;
  height?: number;
  thumbnail?: string;
  webpage_url?: string;
  formats?: YtDlpFormat[];
}

function buildQualityOptions(info: YtDlpInfo): QualityOption[] {
  const formats = Array.isArray(info.formats) ? info.formats : [];
  const duration = typeof info.duration === 'number' && info.duration > 0 ? info.duration : 30;

  const videoFormats = formats.filter((f) => f.vcodec && f.vcodec !== 'none' && typeof f.height === 'number');
  const maxHeight = videoFormats.reduce((max, f) => Math.max(max, f.height || 0), info.height || 0);

  const estimateForMaxHeight = (targetH: number): number | null => {
    const candidates = videoFormats
      .filter((f) => (f.height || 0) <= targetH)
      .sort((a, b) => (b.height || 0) - (a.height || 0));
    const pick = candidates[0];
    if (!pick) return null;
    if (typeof pick.filesize === 'number' && pick.filesize > 0) return pick.filesize;
    if (typeof pick.filesize_approx === 'number' && pick.filesize_approx > 0) return pick.filesize_approx;
    if (typeof pick.tbr === 'number' && pick.tbr > 0) {
      return Math.round(((pick.tbr * 1000) / 8) * duration);
    }
    return null;
  };

  const audioOnly = formats
    .filter((f) => (!f.vcodec || f.vcodec === 'none') && f.acodec && f.acodec !== 'none')
    .sort((a, b) => (b.tbr || 0) - (a.tbr || 0))[0];

  const audioApprox =
    audioOnly?.filesize ||
    audioOnly?.filesize_approx ||
    (audioOnly?.tbr ? Math.round(((audioOnly.tbr * 1000) / 8) * duration) : Math.round(192_000 / 8 * duration));

  const presets: Array<{ quality: VideoQuality; label: string; height: number }> = [
    { quality: '2160p', label: '2160p 4K', height: 2160 },
    { quality: '1080p', label: '1080p Full HD', height: 1080 },
    { quality: '720p', label: '720p HD', height: 720 },
    { quality: '480p', label: '480p SD', height: 480 },
  ];

  const options: QualityOption[] = [];
  for (const preset of presets) {
    if (maxHeight === 0 || maxHeight >= preset.height || preset.height <= 1080) {
      if (maxHeight === 0 || preset.height <= Math.max(maxHeight, 720)) {
        options.push({
          quality: preset.quality,
          label: preset.label,
          height: preset.height,
          approxBytes: estimateForMaxHeight(preset.height),
        });
      }
    }
  }

  if (options.length === 0) {
    options.push({
      quality: '1080p',
      label: '1080p Full HD',
      height: 1080,
      approxBytes: estimateForMaxHeight(1080),
    });
  }

  options.push({
    quality: 'audio',
    label: 'Audio Only',
    height: null,
    approxBytes: audioApprox,
  });

  return options;
}

export async function inspectMediaUrl(rawUrl: string): Promise<InspectedReel> {
  const validUrl = await validateMediaUrl(rawUrl);
  await ensureEngineReady();
  const cookies = await getCookiesStatus();

  const args = [
    ENGINE_BINARY_PATH,
    '--js-runtimes',
    'node',
    '--dump-single-json',
    '--no-playlist',
    '--no-warnings',
    '--socket-timeout',
    '20',
    '--user-agent',
    BROWSER_USER_AGENT,
  ];

  if (cookies.hasCookies) {
    args.push('--cookies', ENGINE_COOKIES_PATH);
  }

  args.push('--', validUrl.toString());

  let stdout = '';
  try {
    const res = await execFileAsync(getPythonCommand(), args, {
      maxBuffer: 20 * 1024 * 1024,
      timeout: 35000,
    });
    stdout = res.stdout;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('not a bot')) {
      throw new Error(
        'YouTube blocked this cloud server IP with a bot verification check. Add YouTube cookies in Engine → Session Cookies, or run ReelVault locally.'
      );
    }
    if (msg.includes('Sign in') || msg.includes('login') || msg.includes('Private')) {
      throw new Error('This clip requires login cookies or is set to private.');
    }
    if (msg.includes('Unsupported URL')) {
      throw new Error('This URL does not contain a supported downloadable video.');
    }
    throw new Error('Failed to inspect media URL. Check that the post is public and try again.');
  }

  const info = JSON.parse(stdout) as YtDlpInfo;
  const platform = detectPlatformFromUrl(info.webpage_url || validUrl.toString());
  const rawThumb = typeof info.thumbnail === 'string' && info.thumbnail.startsWith('http') ? info.thumbnail : null;
  const proxiedThumbnail = rawThumb ? `/api/thumbnail?url=${encodeURIComponent(rawThumb)}` : null;

  return {
    id: crypto.randomUUID(),
    sourceUrl: validUrl.toString(),
    title: sanitizeFilename(info.title || `${platform} reel`, `${platform}_reel`),
    author: (info.uploader || info.channel || info.creator || info.uploader_id || 'Creator').slice(0, 64),
    platform,
    durationSec: typeof info.duration === 'number' ? Math.max(0, Math.round(info.duration)) : 0,
    width: typeof info.width === 'number' ? info.width : null,
    height: typeof info.height === 'number' ? info.height : null,
    thumbnailUrl: proxiedThumbnail,
    availableQualities: buildQualityOptions(info),
    inspectedAt: new Date().toISOString(),
  };
}

function getMimeTypeForFormat(format: MediaFormat): string {
  switch (format) {
    case 'mp4':
      return 'video/mp4';
    case 'webm':
      return 'video/webm';
    case 'mov':
      return 'video/quicktime';
    case 'mp3':
      return 'audio/mpeg';
    case 'm4a':
      return 'audio/mp4';
    default:
      return 'application/octet-stream';
  }
}

function emitJobEvent(job: InternalJob): void {
  const payload: DownloadJobEvent = {
    jobId: job.id,
    status: job.status,
    progressPct: job.progressPct,
    stageLabel: job.stageLabel,
    speedLabel: job.speedLabel,
    etaLabel: job.etaLabel,
    fileName: job.fileName,
    fileSizeBytes: job.fileSizeBytes,
    mimeType: job.mimeType,
    errorMessage: job.errorMessage,
  };
  for (const listener of job.listeners) {
    listener(payload);
  }
}

export function getActiveJobCount(): number {
  let running = 0;
  for (const job of activeJobs.values()) {
    if (job.status !== 'ready' && job.status !== 'error') running++;
  }
  return running + pendingStarts;
}

export async function startDownloadJob(params: {
  url: string;
  quality: VideoQuality;
  format: MediaFormat;
  title?: string;
}): Promise<string> {
  // Reserve a slot synchronously so a burst of requests can't all slip past the limit.
  if (getActiveJobCount() >= MAX_ACTIVE_JOBS) {
    throw new TooManyJobsError(MAX_ACTIVE_JOBS);
  }
  pendingStarts++;
  try {
    return await startDownloadJobInternal(params);
  } finally {
    pendingStarts--;
  }
}

async function startDownloadJobInternal(params: {
  url: string;
  quality: VideoQuality;
  format: MediaFormat;
  title?: string;
}): Promise<string> {
  const validUrl = await validateMediaUrl(params.url);
  await ensureEngineReady();
  await fs.mkdir(TEMP_ROOT_DIR, { recursive: true });

  const jobId = crypto.randomUUID();
  const jobDir = resolveConfinedPath(TEMP_ROOT_DIR, jobId);
  await fs.mkdir(jobDir, { recursive: true });

  const safeBaseTitle = sanitizeFilename(params.title || 'reel_clip');
  const outputTemplate = resolveConfinedPath(jobDir, `${safeBaseTitle}.%(ext)s`);

  const job: InternalJob = {
    id: jobId,
    jobDir,
    status: 'queued',
    progressPct: 5,
    stageLabel: 'Preparing stream',
    createdAt: Date.now(),
    listeners: new Set(),
  };
  activeJobs.set(jobId, job);

  const isAudio = params.quality === 'audio' || params.format === 'mp3' || params.format === 'm4a';
  const targetAudioFormat = params.format === 'm4a' ? 'm4a' : 'mp3';
  const targetVideoFormat =
    params.format === 'webm' || params.format === 'mov' ? params.format : 'mp4';

  const cookies = await getCookiesStatus();

  const args: string[] = [
    ENGINE_BINARY_PATH,
    '--js-runtimes',
    'node',
    '--newline',
    '--no-playlist',
    '--no-warnings',
    '--socket-timeout',
    '25',
    '--user-agent',
    BROWSER_USER_AGENT,
  ];

  if (cookies.hasCookies) {
    args.push('--cookies', ENGINE_COOKIES_PATH);
  }

  if (isAudio) {
    args.push('-f', 'ba/b', '-x', '--audio-format', targetAudioFormat, '--audio-quality', '0');
  } else {
    const heightMap: Record<Exclude<VideoQuality, 'audio'>, number> = {
      '2160p': 2160,
      '1080p': 1080,
      '720p': 720,
      '480p': 480,
    };
    const maxH = heightMap[params.quality === 'audio' ? '1080p' : params.quality] ?? 1080;
    args.push('-f', `bv*[height<=${maxH}]+ba/b[height<=${maxH}]/bv*+ba/b`);

    if (targetVideoFormat === 'mp4') {
      args.push('-S', 'ext:mp4:m4a,vcodec:h264', '--merge-output-format', 'mp4');
    } else if (targetVideoFormat === 'webm') {
      args.push('--merge-output-format', 'webm');
    } else {
      args.push('--merge-output-format', 'mov');
    }
  }

  args.push('-o', outputTemplate, '--', validUrl.toString());

  // Run download asynchronously so SSE stream captures live output
  queueMicrotask(() => {
    job.status = 'downloading';
    job.progressPct = 10;
    job.stageLabel = 'Fetching video stream';
    emitJobEvent(job);

    const child = spawn(getPythonCommand(), args, { stdio: ['ignore', 'pipe', 'pipe'] });
    job.child = child;
    let stderrText = '';

    const handleLine = (rawLine: string) => {
      const line = rawLine.trim();
      if (!line) return;

      const dlMatch = line.match(/\[download\]\s+(\d+(?:\.\d+)?)%(?:\s+of\s+[^\s]+)?(?:\s+at\s+([^\s]+))?(?:\s+ETA\s+([^\s]+))?/);
      if (dlMatch) {
        const rawPct = Number.parseFloat(dlMatch[1]);
        job.status = 'downloading';
        job.progressPct = Math.min(88, Math.max(10, Math.round(10 + rawPct * 0.78)));
        job.stageLabel = `Downloading stream (${Math.round(rawPct)}%)`;
        job.speedLabel = dlMatch[2] || undefined;
        job.etaLabel = dlMatch[3] || undefined;
        emitJobEvent(job);
        return;
      }

      if (line.includes('[Merger]') || line.includes('[ExtractAudio]') || line.includes('[VideoConvertor]')) {
        job.status = 'merging';
        job.progressPct = 92;
        job.stageLabel = isAudio ? 'Converting audio track' : 'Merging video & audio';
        job.speedLabel = undefined;
        job.etaLabel = undefined;
        emitJobEvent(job);
      }
    };

    let stdoutBuffer = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdoutBuffer += chunk.toString('utf8');
      const lines = stdoutBuffer.split(/\r?\n/);
      stdoutBuffer = lines.pop() || '';
      for (const l of lines) handleLine(l);
    });

    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      stderrText += text;
      for (const l of text.split(/\r?\n/)) handleLine(l);
    });

    child.on('error', async (err) => {
      job.status = 'error';
      job.errorMessage = err.message;
      job.stageLabel = 'Download engine failed';
      emitJobEvent(job);
      await fs.rm(job.jobDir, { recursive: true, force: true }).catch(() => {});
    });

    child.on('close', async (code) => {
      if (stdoutBuffer.trim()) handleLine(stdoutBuffer);

      if (code !== 0) {
        job.status = 'error';
        job.stageLabel = 'Extraction failed';
        job.errorMessage = stderrText.includes('not a bot')
          ? 'YouTube blocked this cloud server IP with a bot check. Add session cookies in the Engine tab or run locally.'
          : stderrText.includes('Sign in') || stderrText.includes('Private')
          ? 'Source clip is private or blocked without session cookies.'
          : 'Unable to extract media stream at the selected quality.';
        emitJobEvent(job);
        await fs.rm(job.jobDir, { recursive: true, force: true }).catch(() => {});
        return;
      }

      try {
        const files = await fs.readdir(job.jobDir);
        const mediaFiles = files.filter((f) => !f.endsWith('.part') && !f.endsWith('.ytdl'));
        if (mediaFiles.length === 0) {
          throw new Error('No output file produced by download engine.');
        }

        const pickedName = mediaFiles[0];
        const resolvedFile = resolveConfinedPath(job.jobDir, pickedName);
        const stat = await fs.stat(resolvedFile);
        const actualExt = path.extname(pickedName).replace('.', '').toLowerCase() as MediaFormat;

        job.filePath = resolvedFile;
        job.fileName = pickedName;
        job.fileSizeBytes = stat.size;
        job.mimeType = getMimeTypeForFormat(actualExt || (isAudio ? targetAudioFormat : targetVideoFormat));
        job.status = 'ready';
        job.progressPct = 100;
        job.stageLabel = 'Ready to save locally';
        emitJobEvent(job);
      } catch (err) {
        job.status = 'error';
        job.stageLabel = 'Output file error';
        job.errorMessage = err instanceof Error ? err.message : 'Failed to finalize downloaded file.';
        emitJobEvent(job);
        await fs.rm(job.jobDir, { recursive: true, force: true }).catch(() => {});
      }
    });
  });

  return jobId;
}

export function getJobSnapshot(jobId: string): DownloadJobEvent | null {
  const job = activeJobs.get(jobId);
  if (!job) return null;
  return {
    jobId: job.id,
    status: job.status,
    progressPct: job.progressPct,
    stageLabel: job.stageLabel,
    speedLabel: job.speedLabel,
    etaLabel: job.etaLabel,
    fileName: job.fileName,
    fileSizeBytes: job.fileSizeBytes,
    mimeType: job.mimeType,
    errorMessage: job.errorMessage,
  };
}

export function subscribeToJob(
  jobId: string,
  listener: (event: DownloadJobEvent) => void
): (() => void) | null {
  const job = activeJobs.get(jobId);
  if (!job) return null;
  job.listeners.add(listener);
  return () => {
    job.listeners.delete(listener);
  };
}

export function getCompletedJobFile(jobId: string): {
  filePath: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
} | null {
  const job = activeJobs.get(jobId);
  if (!job || job.status !== 'ready' || !job.filePath || !job.fileName) {
    return null;
  }
  return {
    filePath: job.filePath,
    fileName: job.fileName,
    mimeType: job.mimeType || 'video/mp4',
    fileSizeBytes: job.fileSizeBytes || 0,
  };
}

export async function cleanupJob(jobId: string): Promise<void> {
  const job = activeJobs.get(jobId);
  if (!job) return;
  activeJobs.delete(jobId);
  if (job.child && job.status !== 'ready' && job.status !== 'error') {
    job.child.kill();
  }
  await fs.rm(job.jobDir, { recursive: true, force: true }).catch(() => {});
}

// Sweep abandoned jobs: finished/failed ones nobody fetched, plus anything absurdly old
setInterval(() => {
  const now = Date.now();
  for (const [id, job] of activeJobs.entries()) {
    const age = now - job.createdAt;
    const finished = job.status === 'ready' || job.status === 'error';
    if ((finished && age > FINISHED_JOB_TTL_MS) || age > ABSOLUTE_JOB_TTL_MS) {
      void cleanupJob(id);
    }
  }
}, 5 * 60 * 1000).unref();
