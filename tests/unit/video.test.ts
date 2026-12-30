import { describe, expect, it } from 'vitest';
import { embedUrl, parseVideoUrl, youtubeThumbnail, type ParsedVideo } from '../../src/lib/video.ts';

const ID = 'dQw4w9WgXcQ';
const youtube: ParsedVideo = { provider: 'youtube', id: ID, url: `https://www.youtube.com/watch?v=${ID}` };

describe('parseVideoUrl', () => {
  it.each([
    `https://www.youtube.com/watch?v=${ID}`,
    `https://youtube.com/watch?v=${ID}&t=42s`,
    `https://m.youtube.com/watch?v=${ID}`,
    `https://youtu.be/${ID}`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://www.youtube.com/embed/${ID}`,
    `https://www.youtube-nocookie.com/embed/${ID}`,
  ])('recognises the YouTube video in %s', (url) => {
    expect(parseVideoUrl(url)).toEqual(youtube);
  });

  it('recognises Vimeo page and player links', () => {
    const vimeo: ParsedVideo = { provider: 'vimeo', id: '123456789', url: 'https://vimeo.com/123456789' };
    expect(parseVideoUrl('https://vimeo.com/123456789')).toEqual(vimeo);
    expect(parseVideoUrl('https://player.vimeo.com/video/123456789?h=abc')).toEqual(vimeo);
  });

  it('keeps any other https page as a plain external link that is never embedded', () => {
    const v = parseVideoUrl('https://example.org/talks/intro');
    expect(v?.provider).toBe('external');
    expect(embedUrl(v as ParsedVideo)).toBeNull();
  });

  it('does not treat look-alike hosts as YouTube', () => {
    for (const url of [`https://youtube.com.evil.example/watch?v=${ID}`, `https://notyoutube.com/watch?v=${ID}`]) {
      const v = parseVideoUrl(url);
      expect(v?.provider).not.toBe('youtube');
      expect(embedUrl(v as ParsedVideo)).toBeNull();
    }
  });

  it.each([
    ['plain http', `http://www.youtube.com/watch?v=${ID}`],
    ['a javascript: URL', 'javascript:alert(1)'],
    ['a data: URL', 'data:text/html,<script>alert(1)</script>'],
    ['ftp', 'ftp://example.org/video.mp4'],
    ['text that is not a URL', 'not a url'],
    ['an empty string', ''],
    ['a host without a dot', 'https://localhost/video'],
    ['a YouTube id of the wrong length', 'https://www.youtube.com/watch?v=abc'],
  ])('rejects %s', (_label, url) => {
    expect(parseVideoUrl(url)).toBeNull();
  });
});

describe('embedUrl and youtubeThumbnail', () => {
  it('embeds YouTube through the privacy-enhanced host only', () => {
    expect(embedUrl(youtube)).toMatch(/^https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ\?/);
  });
  it('embeds Vimeo with do-not-track', () => {
    expect(embedUrl({ provider: 'vimeo', id: '123456789', url: '' })).toBe(
      'https://player.vimeo.com/video/123456789?dnt=1&autoplay=1',
    );
  });
  it('builds the automatic YouTube thumbnail URL', () => {
    expect(youtubeThumbnail(ID)).toBe(`https://i.ytimg.com/vi/${ID}/hqdefault.jpg`);
  });
});
