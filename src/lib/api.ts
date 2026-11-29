import { Capacitor, registerPlugin } from '@capacitor/core';
import type {
  DownloadJobEvent,
  EngineStatus,
  InspectedReel,
  MediaFormat,
  VideoQuality,
} from '../types/reel';

// ---------------------------------------------------------------------------
// Android app mode: the download engine (yt-dlp + FFmpeg) runs on the phone
// through the native "YtBridge" plugin. In a normal browser everything below
// keeps talking to the Express server.
// ---------------------------------------------------------------------------
const isNative = Capacitor.isNativePlatform();

// Also copy finished downloads into the phone's gallery (Movies/ReelVault, Music/ReelVault).
const SAVE_TO_PHONE_GALLERY = true;

interface YtBridgePlugin {
  rpc(options: { fn: string; args: string }): Promise<{ result: string }>;
  saveToGallery(options: { path: string; name: string; mimeType: string }): Promise<{ saved: boolean }>;
}

const YtBridge = registerPlugin<YtBridgePlugin>('YtBridge');

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { result } = await YtBridge.rpc({ fn, args: JSON.stringify(args) });
  const parsed = JSON.parse(result) as { ok: boolean; data?: T; error?: string };
  if (!parsed.ok) {
    throw new Error(parsed.error || 'The download engine reported an error.');
  }
  return parsed.data as T;
}

type NativeJobStatus = DownloadJobEvent & { filePath?: string };

function pollNativeJob(
  jobId: string,
  onProgress: (event: DownloadJobEvent) => void
): Promise<DownloadJobEvent> {
  return new Promise((resolve, reject) => {
    let failures = 0;

    const tick = async () => {
      try {
        const { filePath: _filePath, ...event } = await rpc<NativeJobStatus>('job_status', { jobId });
        failures = 0;
        onProgress(event);
        if (event.status === 'ready') {
          resolve(event);
          return;
        }
        if (event.status === 'error') {
          reject(new Error(event.errorMessage || 'Download job failed.'));
          return;
        }
      } catch (err) {
        failures += 1;
        if (failures >= 5) {
          reject(err instanceof Error ? err : new Error('Lost connection to the download engine.'));
          return;
        }
      }
      setTimeout(tick, 600);
    };

    void tick();
  });
}

export async function fetchEngineStatus(force = false): Promise<EngineStatus> {
  if (isNative) return rpc<EngineStatus>('engine_status', { force });
  const res = await fetch(`/api/engine/status${force ? '?force=1' : ''}`);
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || 'Failed to check engine status.');
  }
  return data as EngineStatus;
}

export async function triggerEngineUpdate(): Promise<EngineStatus> {
  if (isNative) return rpc<EngineStatus>('engine_update');
  const res = await fetch('/api/engine/update', { method: 'POST' });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || 'Failed to update download engine.');
  }
  return data as EngineStatus;
}

export async function saveEngineCookiesApi(
  cookies: string
): Promise<{ hasCookies: boolean; cookieCount: number }> {
  if (isNative) return rpc('cookies_save', { content: cookies });
  const res = await fetch('/api/engine/cookies', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cookies }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || 'Failed to save session cookies.');
  }
  return data as { hasCookies: boolean; cookieCount: number };
}

export async function clearEngineCookiesApi(): Promise<void> {
  if (isNative) {
    await rpc('cookies_clear');
    return;
  }
  const res = await fetch('/api/engine/cookies', { method: 'DELETE' });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data?.error || 'Failed to clear session cookies.');
  }
}

export async function inspectUrlApi(url: string): Promise<InspectedReel> {
  if (isNative) {
    const data = await rpc<Omit<InspectedReel, 'thumbnailUrl'> & { thumbnailPath: string | null }>('inspect', { url });
    const { thumbnailPath, ...rest } = data;
    return { ...rest, thumbnailUrl: thumbnailPath ? Capacitor.convertFileSrc(thumbnailPath) : null };
  }
  const res = await fetch('/api/inspect', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || 'Unable to inspect reel URL.');
  }
  return data as InspectedReel;
}

export async function startDownloadJobApi(params: {
  url: string;
  quality: VideoQuality;
  format: MediaFormat;
  title?: string;
}): Promise<string> {
  if (isNative) {
    const { jobId } = await rpc<{ jobId: string }>('start_job', params);
    return jobId;
  }
  const res = await fetch('/api/download', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok || !data?.jobId) {
    throw new Error(data?.error || 'Failed to start download job.');
  }
  return data.jobId as string;
}

export function waitForJobCompletion(
  jobId: string,
  onProgress: (event: DownloadJobEvent) => void
): Promise<DownloadJobEvent> {
  if (isNative) return pollNativeJob(jobId, onProgress);
  return new Promise((resolve, reject) => {
    const source = new EventSource(`/api/download/${encodeURIComponent(jobId)}/events`);

    source.onmessage = (msg) => {
      try {
        const event = JSON.parse(msg.data) as DownloadJobEvent;
        onProgress(event);
        if (event.status === 'ready') {
          source.close();
          resolve(event);
        } else if (event.status === 'error') {
          source.close();
          reject(new Error(event.errorMessage || 'Download job failed.'));
        }
      } catch {
        // Ignore malformed heartbeat
      }
    };

    source.onerror = () => {
      source.close();
      reject(new Error('Lost connection to download engine stream.'));
    };
  });
}

export async function fetchDownloadedBlob(jobId: string): Promise<{
  blob: Blob;
  mimeType: string;
}> {
  if (isNative) {
    const job = await rpc<NativeJobStatus>('job_status', { jobId });
    if (!job.filePath) {
      throw new Error('Completed media file not available.');
    }
    const mimeType = job.mimeType || 'video/mp4';

    if (SAVE_TO_PHONE_GALLERY) {
      try {
        await YtBridge.saveToGallery({
          path: job.filePath,
          name: job.fileName || 'reel',
          mimeType,
        });
      } catch (err) {
        console.warn('Could not copy to the phone gallery:', err);
      }
    }

    const res = await fetch(Capacitor.convertFileSrc(job.filePath));
    if (!res.ok) {
      throw new Error('Failed to read the downloaded video from the phone.');
    }
    const raw = await res.blob();
    void rpc('cleanup_job', { jobId }).catch(() => {});
    return { blob: new Blob([raw], { type: mimeType }), mimeType };
  }
  const res = await fetch(`/api/download/${encodeURIComponent(jobId)}/file`);
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(text || 'Failed to transfer downloaded video to local gallery.');
  }
  const mimeType = res.headers.get('content-type') || 'video/mp4';
  const blob = await res.blob();
  return { blob, mimeType };
}

export async function fetchThumbnailBlob(thumbnailUrl: string | null): Promise<Blob | null> {
  if (!thumbnailUrl) return null;
  try {
    const res = await fetch(thumbnailUrl);
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob.type.startsWith('image/')) return null;
    return blob;
  } catch {
    return null;
  }
}
