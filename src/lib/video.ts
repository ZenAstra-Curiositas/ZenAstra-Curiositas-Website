// Video URL parsing. Erasable-syntax TypeScript only: this file is also imported by Node scripts.
export type VideoProvider = 'youtube' | 'vimeo' | 'external';
export interface ParsedVideo {
  provider: VideoProvider;
  id: string; // provider video id (empty for external)
  url: string; // canonical https URL
}

const YT_ID = /^[A-Za-z0-9_-]{11}$/;
const VIMEO_ID = /^\d{6,12}$/;

/** Returns null when the value is not a valid https video URL. */
export function parseVideoUrl(input: string): ParsedVideo | null {
  let u: URL;
  try {
    u = new URL(String(input).trim());
  } catch {
    return null;
  }
  if (u.protocol !== 'https:') return null;
  const host = u.hostname.replace(/^www\.|^m\./, '').toLowerCase();

  if (host === 'youtu.be') {
    const id = u.pathname.split('/').filter(Boolean)[0] ?? '';
    return YT_ID.test(id) ? { provider: 'youtube', id, url: `https://www.youtube.com/watch?v=${id}` } : null;
  }
  if (host === 'youtube.com' || host === 'youtube-nocookie.com' || host === 'music.youtube.com') {
    const parts = u.pathname.split('/').filter(Boolean);
    let id = '';
    if (parts[0] === 'watch') id = u.searchParams.get('v') ?? '';
    else if (['embed', 'shorts', 'live', 'v'].includes(parts[0] ?? '')) id = parts[1] ?? '';
    return YT_ID.test(id) ? { provider: 'youtube', id, url: `https://www.youtube.com/watch?v=${id}` } : null;
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const parts = u.pathname.split('/').filter(Boolean);
    const id = [...parts].reverse().find((p) => VIMEO_ID.test(p)) ?? '';
    return VIMEO_ID.test(id) ? { provider: 'vimeo', id, url: `https://vimeo.com/${id}` } : null;
  }
  // Any other https page is allowed as an external link (opens on its own site).
  if (!u.hostname.includes('.')) return null;
  return { provider: 'external', id: '', url: u.toString() };
}

/** Auto-generated thumbnail for YouTube videos (hqdefault exists for every public video). */
export function youtubeThumbnail(id: string): string {
  return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
}

/** Privacy-enhanced embed URL (no cookies until the visitor presses play). */
export function embedUrl(v: ParsedVideo): string | null {
  if (v.provider === 'youtube')
    return `https://www.youtube-nocookie.com/embed/${v.id}?rel=0&modestbranding=1&autoplay=1`;
  if (v.provider === 'vimeo') return `https://player.vimeo.com/video/${v.id}?dnt=1&autoplay=1`;
  return null;
}
