import type { MediaFormat, Platform, VideoQuality } from '../types/reel';

export const AUDIO_COVER_FALLBACK = '/src/assets/images/studio_audio_cover_1795765238075.jpg';

export function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unitIdx = 0;
  while (value >= 1024 && unitIdx < units.length - 1) {
    value /= 1024;
    unitIdx++;
  }
  return `${value >= 10 || unitIdx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[unitIdx]}`;
}

export function formatDuration(seconds: number | null | undefined): string {
  if (!seconds || seconds <= 0) return '0:00';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatShortDate(timestamp: number | string | null | undefined): string {
  if (!timestamp) return '—';
  const date = typeof timestamp === 'number' ? new Date(timestamp) : new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function getPlatformLabel(platform: Platform): string {
  switch (platform) {
    case 'instagram':
      return 'Instagram Reels';
    case 'tiktok':
      return 'TikTok';
    case 'youtube':
      return 'YouTube Shorts';
    case 'x':
      return 'X';
    default:
      return 'Web Video';
  }
}

export function getFormatsForQuality(quality: VideoQuality): MediaFormat[] {
  if (quality === 'audio') {
    return ['mp3', 'm4a'];
  }
  return ['mp4', 'webm', 'mov'];
}

export function normalizeFormatForQuality(
  quality: VideoQuality,
  currentFormat: MediaFormat
): MediaFormat {
  const allowed = getFormatsForQuality(quality);
  if (allowed.includes(currentFormat)) {
    return currentFormat;
  }
  return allowed[0];
}

export function parseUrlLines(rawInput: string): string[] {
  const lines = rawInput
    .split(/[\r\n\s]+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && /^https?:\/\//i.test(line));
  return Array.from(new Set(lines));
}
