import type { Video } from './content.ts';
import { parseVideoUrl, embedUrl } from './video.ts';

/**
 * Everything a page needs to present a video. A thumbnail is used only when the editor supplied one (upload or URL):
 * it is never fetched from the video host automatically, so nothing reaches YouTube or Vimeo until the visitor presses play.
 */
export function videoMeta(v: Video) {
  const parsed = parseVideoUrl(v.data.videoUrl);
  if (!parsed) throw new Error(`Video "${v.id}" has an invalid URL: ${v.data.videoUrl}`);
  const thumb = v.data.thumbnail || v.data.thumbnailUrl;
  const host = new URL(parsed.url).hostname.replace(/^www\./, '');
  return { parsed, thumb, embed: embedUrl(parsed), host };
}
