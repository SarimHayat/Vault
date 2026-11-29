import type { Platform } from '../types/reel';

export function detectPlatformClientFallback(rawUrl: string): Platform {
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
