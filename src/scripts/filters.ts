/* Progressive filtering, searching and sorting for card lists. Without JavaScript every item stays visible. */
export function initFilters(): void {
  const root = document.querySelector<HTMLElement>('[data-filter-root]');
  if (!root) return;
  const items = Array.from(root.querySelectorAll<HTMLElement>('[data-item]'));
  const grid = items[0]?.parentElement;
  if (!grid) return;

  const search = root.querySelector<HTMLInputElement>('[data-filter-search]');
  const selects = Array.from(root.querySelectorAll<HTMLSelectElement>('select[data-filter-key]'));
  const chips = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-filter-chip]'));
  const sortSel = root.querySelector<HTMLSelectElement>('[data-filter-sort]');
  const count = root.querySelector<HTMLElement>('[data-filter-count]');
  const empty = root.querySelector<HTMLElement>('[data-filter-empty]');
  const reset = root.querySelector<HTMLElement>('[data-filter-reset]');
  const noun = root.dataset.noun ?? 'item';

  const state: Record<string, string> = {};
  const params = new URLSearchParams(window.location.search);
  const keys = new Set<string>([
    ...selects.map((s) => s.dataset.filterKey!),
    ...chips.map((c) => c.dataset.filterKey!),
  ]);
  keys.forEach((k) => {
    state[k] = params.get(k) ?? '';
  });
  let q = params.get('q') ?? '';
  let sort = params.get('sort') ?? sortSel?.value ?? '';

  const norm = (s: string) => s.trim().toLowerCase();
  const date = (el: HTMLElement) => el.dataset.date ?? '';

  const comparators: Record<string, (a: HTMLElement, b: HTMLElement) => number> = {
    newest: (a, b) => date(b).localeCompare(date(a)),
    oldest: (a, b) => date(a).localeCompare(date(b)),
    title: (a, b) => (a.dataset.title ?? '').localeCompare(b.dataset.title ?? ''),
    order: (a, b) => Number(a.dataset.order ?? 0) - Number(b.dataset.order ?? 0) || date(b).localeCompare(date(a)),
  };

  const apply = () => {
    const tokens = norm(q).split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const el of items) {
      const text = el.dataset.text ?? '';
      let ok = tokens.every((t) => text.includes(t));
      for (const k of keys) if (ok && state[k] && norm(el.dataset[k] ?? '') !== norm(state[k])) ok = false;
      el.hidden = !ok;
      if (ok) {
        shown++;
        el.classList.add('is-in');
      }
    }
    const cmp = comparators[sort];
    if (cmp) [...items].sort(cmp).forEach((el) => grid.append(el));
    if (count) count.textContent = `Showing ${shown} of ${items.length} ${noun}${items.length === 1 ? '' : 's'}`;
    if (empty) empty.hidden = shown !== 0;
    chips.forEach((c) =>
      c.setAttribute('aria-pressed', String((state[c.dataset.filterKey!] ?? '') === (c.dataset.filterValue ?? ''))),
    );
    selects.forEach((s) => (s.value = state[s.dataset.filterKey!] ?? ''));
    if (search && search.value !== q) search.value = q;
    if (sortSel && sort) sortSel.value = sort;

    const next = new URLSearchParams();
    keys.forEach((k) => state[k] && next.set(k, state[k]));
    if (q) next.set('q', q);
    if (sort && sort !== sortSel?.options[0]?.value) next.set('sort', sort);
    const qs = next.toString();
    history.replaceState(null, '', qs ? `?${qs}` : window.location.pathname);
  };

  search?.addEventListener('input', () => {
    q = search.value;
    apply();
  });
  selects.forEach((s) =>
    s.addEventListener('change', () => {
      state[s.dataset.filterKey!] = s.value;
      apply();
    }),
  );
  chips.forEach((c) =>
    c.addEventListener('click', () => {
      state[c.dataset.filterKey!] = c.dataset.filterValue ?? '';
      apply();
    }),
  );
  sortSel?.addEventListener('change', () => {
    sort = sortSel.value;
    apply();
  });
  reset?.addEventListener('click', () => {
    keys.forEach((k) => (state[k] = ''));
    q = '';
    apply();
  });
  root.querySelector('[data-filter-form]')?.addEventListener('submit', (e) => e.preventDefault());
  apply();
}
