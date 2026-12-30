/* Click-to-play: nothing is requested from YouTube/Vimeo until the visitor presses play. */
const ALLOWED =
  /^https:\/\/(www\.youtube-nocookie\.com\/embed\/[A-Za-z0-9_-]{11}|player\.vimeo\.com\/video\/\d{6,12})(\?|$)/;

export function initVideo(): void {
  document.querySelectorAll<HTMLButtonElement>('[data-video-play]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const host = btn.closest<HTMLElement>('[data-video]');
      const url = btn.dataset.embed ?? '';
      if (!host || !ALLOWED.test(url)) return;
      const frame = document.createElement('iframe');
      frame.src = url;
      frame.title = host.dataset.title ?? 'Video player';
      frame.className = 'video-frame';
      frame.allow =
        'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen';
      frame.allowFullscreen = true;
      frame.referrerPolicy = 'strict-origin-when-cross-origin';
      host.replaceChildren(frame);
      frame.focus();
    });
  });
}
