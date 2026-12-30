/* Site search: loads the static, public-only search index on first use and matches it in the browser, so nothing
   typed is sent anywhere. Results are built with textContent (never innerHTML), so indexed text can never inject
   markup. Results are ordinary links: Tab, ↑ and ↓ move between them and Enter opens them. */
import { MIN_QUERY, excerpt, search, terms, type SearchEntry } from '../lib/search-match.ts';

const LIMIT = 8;

export function initSearch(): void {
  const dlg = document.querySelector<HTMLDialogElement>('[data-search-dialog]');
  const input = dlg?.querySelector<HTMLInputElement>('[data-search-input]');
  const list = dlg?.querySelector<HTMLUListElement>('[data-search-results]');
  const status = dlg?.querySelector<HTMLElement>('[data-search-status]');
  const note = dlg?.querySelector<HTMLElement>('[data-search-message]');
  if (!dlg || !input || !list || !status || !note) return;

  let index: SearchEntry[] | null = null;
  let loading: Promise<void> | null = null;

  const say = (message: string) => {
    note.textContent = message;
    note.hidden = !message;
  };

  const load = () => {
    loading ??= fetch(dlg.dataset.index ?? '')
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json() as Promise<SearchEntry[]>;
      })
      .then((entries) => {
        index = entries;
      })
      .catch((error: unknown) => {
        loading = null; // try again the next time search is used
        throw error;
      });
    return loading;
  };

  const span = (className: string, text: string) => {
    const element = document.createElement('span');
    element.className = className;
    element.textContent = text;
    return element;
  };

  const result = (entry: SearchEntry, words: string[]) => {
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.href = entry.url;
    link.append(
      span('search__type', entry.type),
      span('search__result-title', entry.title),
      span('search__summary', excerpt(entry, words)),
    );
    item.append(link);
    return item;
  };

  const render = () => {
    const query = input.value.trim();
    list.replaceChildren();
    status.textContent = '';
    say('');
    if (query.length < MIN_QUERY) return;
    if (!index) {
      say(loading ? 'Loading search…' : 'Search is unavailable right now. Please use the menu instead.');
      return;
    }
    const hits = search(index, query);
    const words = terms(query);
    list.append(...hits.slice(0, LIMIT).map((entry) => result(entry, words)));
    if (!hits.length) {
      say(`No results for “${query}”. Check the spelling or try a different word.`);
      status.textContent = 'No results';
      return;
    }
    status.textContent = `${hits.length} result${hits.length === 1 ? '' : 's'}`;
    if (hits.length > LIMIT) say(`Showing the first ${LIMIT} of ${hits.length} results. Add a word to narrow them.`);
  };

  const fetchThenRender = () => {
    load().then(render, () => {
      say('Search is unavailable right now. Please use the menu instead.');
      status.textContent = 'Search is unavailable';
    });
  };

  const open = () => {
    if (!dlg.open) dlg.showModal();
    input.value = '';
    render();
    input.focus();
    fetchThenRender();
  };

  const links = () => Array.from(list.querySelectorAll<HTMLAnchorElement>('a'));

  document.querySelectorAll('[data-search-open]').forEach((button) => button.addEventListener('click', open));
  window.addEventListener('keydown', (event) => {
    const target = event.target as HTMLElement | null;
    const typing =
      !!target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable);
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      open();
    } else if (event.key === '/' && !typing && !dlg.open) {
      event.preventDefault();
      open();
    }
  });
  dlg.addEventListener('click', (event) => {
    if (event.target === dlg) dlg.close(); // click on the backdrop
  });
  input.addEventListener('input', () => {
    render();
    if (!index) fetchThenRender();
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault(); // otherwise the first press only clears the field
      dlg.close();
      return;
    }
    const [first] = links();
    if (!first) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      first.focus();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      first.click();
    }
  });
  list.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const all = links();
    const at = all.indexOf(document.activeElement as HTMLAnchorElement);
    const next = at + (event.key === 'ArrowDown' ? 1 : -1);
    if (next < 0) input.focus();
    else all[Math.min(next, all.length - 1)]?.focus();
  });
  // A result on the current page only moves to an anchor, so the dialog has to be closed by hand.
  list.addEventListener('click', (event) => {
    const newTab = event.ctrlKey || event.metaKey || event.shiftKey;
    if (!newTab && (event.target as HTMLElement).closest('a')) dlg.close();
  });
}
