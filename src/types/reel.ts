export type Platform = 'instagram' | 'tiktok' | 'youtube' | 'x' | 'web';

export type VideoQuality = '2160p' | '1080p' | '720p' | '480p' | 'audio';

export type MediaFormat = 'mp4' | 'webm' | 'mov' | 'mp3' | 'm4a';

export type WorkspaceView = 'capture' | 'gallery' | 'folders' | 'engine';

export interface QualityOption {
  quality: VideoQuality;
  label: string;
  height: number | null;
  approxBytes: number | null;
}

export interface InspectedReel {
  id: string;
  sourceUrl: string;
  title: string;
  author: string;
  platform: Platform;
  durationSec: number;
  width: number | null;
  height: number | null;
  thumbnailUrl: string | null;
  availableQualities: QualityOption[];
  inspectedAt: string;
}

export type QueueStatus =
  | 'inspecting'
  | 'ready'
  | 'downloading'
  | 'merging'
  | 'saving'
  | 'completed'
  | 'error';

export interface QueueItem {
  id: string;
  sourceUrl: string;
  status: QueueStatus;
  progressPct: number;
  stageLabel: string;
  speedLabel?: string;
  etaLabel?: string;
  metadata: InspectedReel | null;
  selectedQuality: VideoQuality;
  selectedFormat: MediaFormat;
  targetFolderId: string;
  errorMessage?: string;
  savedReelId?: string;
}

export interface CustomFolder {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
}

export interface SavedReel {
  id: string;
  title: string;
  author: string;
  platform: Platform;
  sourceUrl: string;
  folderId: string;
  quality: VideoQuality;
  format: MediaFormat;
  width: number | null;
  height: number | null;
  durationSec: number;
  fileSizeBytes: number;
  mimeType: string;
  videoBlob: Blob;
  thumbnailBlob: Blob | null;
  createdAt: number;
}

export interface EngineStatus {
  installed: boolean;
  currentVersion: string | null;
  latestVersion: string | null;
  updateAvailable: boolean;
  releaseNotes: string;
  releaseDate: string | null;
  releaseUrl: string | null;
  ffmpegAvailable: boolean;
  ffmpegVersion: string | null;
  lastCheckedAt: string | null;
  lastUpdatedAt: string | null;
  updating: boolean;
  error: string | null;
  hasCookies?: boolean;
  cookieCount?: number;
}

export interface DownloadJobEvent {
  jobId: string;
  status: 'queued' | 'downloading' | 'merging' | 'ready' | 'error';
  progressPct: number;
  stageLabel: string;
  speedLabel?: string;
  etaLabel?: string;
  fileName?: string;
  fileSizeBytes?: number;
  mimeType?: string;
  errorMessage?: string;
}
