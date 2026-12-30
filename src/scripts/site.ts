/* Site-wide behaviour: reveal-on-scroll, header state, mobile navigation, image fade-in.
   Heavier features (search, filters, video, contact form) are loaded only on pages that need them. */
const doc = document;
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* Reveal on scroll */
const revealEls = Array.from(doc.querySelectorAll<HTMLElement>('.reveal'));
if ('IntersectionObserver' in window && !reduceMotion) {
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (e.isIntersecting) {
          e.target.classList.add('is-in');
          io.unobserve(e.target);
        }
      }
    },
    { rootMargin: '0px 0px -6% 0px', threshold: 0.06 },
  );
  revealEls.forEach((el) => io.observe(el));
} else {
  revealEls.forEach((el) => el.classList.add('is-in'));
}

/* Smooth image fade-in once loaded */
doc.querySelectorAll<HTMLImageElement>('img[data-fade]').forEach((img) => {
  const done = () => img.classList.add('is-loaded');
  if (img.complete && img.naturalWidth > 0) done();
  else {
    img.addEventListener('load', done, { once: true });
    img.addEventListener('error', done, { once: true });
  }
});

/* Header: stronger glass once the page has scrolled */
const header = doc.querySelector<HTMLElement>('[data-header]');
let ticking = false;
const onScroll = () => {
  if (ticking) return;
  ticking = true;
  requestAnimationFrame(() => {
    header?.classList.toggle('is-scrolled', window.scrollY > 8);
    ticking = false;
  });
};
window.addEventListener('scroll', onScroll, { passive: true });
onScroll();

/* Mobile navigation (a disclosure: Esc closes, outside click closes, focus returns to the button) */
const toggle = doc.querySelector<HTMLButtonElement>('[data-nav-toggle]');
const panel = doc.querySelector<HTMLElement>('[data-mobile-nav]');
if (toggle && panel && header) {
  const setOpen = (open: boolean, returnFocus = false) => {
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    panel.hidden = !open;
    header.classList.toggle('nav-open', open);
    doc.documentElement.classList.toggle('nav-locked', open);
    if (open) panel.querySelector<HTMLElement>('a')?.focus({ preventScroll: true });
    else if (returnFocus) toggle.focus();
  };
  toggle.addEventListener('click', () => setOpen(panel.hidden));
  panel.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('a')) setOpen(false);
  });
  doc.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !panel.hidden) setOpen(false, true);
  });
  doc.addEventListener('click', (e) => {
    if (!panel.hidden && !(e.target as HTMLElement).closest('.site-header')) setOpen(false);
  });
  window.matchMedia('(min-width: 1081px)').addEventListener('change', (m) => m.matches && setOpen(false));
}

/* Contents lists of long documents sit open beside the text on wide screens and start closed on narrow ones */
if (window.matchMedia('(min-width: 961px)').matches) {
  doc.querySelectorAll<HTMLDetailsElement>('details[data-open-wide]').forEach((d) => (d.open = true));
}

/* Features loaded only where present */
if (doc.querySelector('[data-search-dialog]')) import('./search.ts').then((m) => m.initSearch());
if (doc.querySelector('[data-filter-root]')) import('./filters.ts').then((m) => m.initFilters());
if (doc.querySelector('[data-video-play]')) import('./video.ts').then((m) => m.initVideo());
if (doc.querySelector('[data-contact-form]')) import('./contact.ts').then((m) => m.initContact());
