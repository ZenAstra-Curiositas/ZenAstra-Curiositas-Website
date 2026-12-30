import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkRehype from 'remark-rehype';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import rehypeStringify from 'rehype-stringify';
import { visit } from 'unist-util-visit';
import type { Root, Element, ElementContent } from 'hast';
import { withBase, isExternal } from './url.ts';

/**
 * All CMS-authored Markdown goes through this one pipeline:
 *  1. raw HTML in Markdown is NOT parsed (it is dropped), so scripts/iframes cannot be injected;
 *  2. the result is sanitised again (defence in depth);
 *  3. links/images are made base-path safe, external links get rel="noopener noreferrer",
 *     images are lazy-loaded and a title becomes a figure caption;
 *  4. images from other hosts are replaced by their description (opening a page must not contact a third party).
 */
interface TextNode {
  type: string;
  value?: string;
  children?: TextNode[];
}
const textOf = (n: TextNode): string => (n.type === 'text' ? (n.value ?? '') : (n.children ?? []).map(textOf).join(''));
const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');

/** A titled image becomes a figure with that title as its caption. */
function toFigure(image: Element): Element {
  const title = String(image.properties.title);
  delete image.properties.title;
  return {
    type: 'element',
    tagName: 'figure',
    properties: {},
    children: [
      image,
      { type: 'element', tagName: 'figcaption', properties: {}, children: [{ type: 'text', value: title }] },
    ],
  };
}

/** Elements that may contain a figure. A paragraph, a link or a heading may not. */
const HOLDS_FIGURES = new Set(['blockquote', 'div', 'li', 'td', 'th']);

function rehypeSite() {
  return (tree: Root) => {
    const seen = new Map<string, number>();
    visit(tree, 'element', (node: Element, index, parent) => {
      const tag = node.tagName;
      if (tag === 'p') {
        // A picture on a line of its own: the figure takes the place of the paragraph.
        const content = node.children.filter((c) => c.type !== 'text' || c.value.trim());
        const [only] = content;
        const lone = content.length === 1 && only.type === 'element' && only.tagName === 'img';
        if (lone && only.properties.title && !isExternal(String(only.properties.src ?? ''))) {
          const figure = toFigure(only);
          node.tagName = figure.tagName;
          node.children = figure.children;
        }
      }
      if (/^h[2-4]$/.test(tag)) {
        const base = slug(textOf(node)) || 'section';
        const n = (seen.get(base) ?? 0) + 1;
        seen.set(base, n);
        node.properties = { ...node.properties, id: n === 1 ? base : `${base}-${n}` };
      }
      if (tag === 'a' && typeof node.properties?.href === 'string') {
        const href = node.properties.href;
        if (isExternal(href) && !href.startsWith('mailto:')) {
          node.properties.rel = ['noopener', 'noreferrer'];
          node.properties.target = '_blank';
        } else if (!href.startsWith('#')) node.properties.href = withBase(href);
      }
      if (tag === 'img') {
        const p = node.properties ?? (node.properties = {});
        if (typeof p.src === 'string' && isExternal(p.src) && parent && typeof index === 'number') {
          // Never load an image from another host: keep its description instead.
          const alt: ElementContent = { type: 'text', value: typeof p.alt === 'string' ? p.alt : '' };
          (parent.children as ElementContent[])[index] = alt;
          return;
        }
        if (typeof p.src === 'string') p.src = withBase(p.src);
        p.loading = 'lazy';
        p.decoding = 'async';
        const flow = parent?.type === 'root' || (parent?.type === 'element' && HOLDS_FIGURES.has(parent.tagName));
        if (p.title && flow && typeof index === 'number') {
          (parent.children as ElementContent[])[index] = toFigure(node);
          return 'skip';
        }
      }
    });
  };
}

const schema = {
  ...defaultSchema,
  // Only what Markdown can legitimately produce; no ids from authors (we add heading ids ourselves).
  attributes: {
    ...defaultSchema.attributes,
    img: ['src', 'alt', 'title', 'width', 'height'],
  },
};

const processor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkRehype)
  .use(rehypeSanitize, schema)
  .use(rehypeSite)
  .use(rehypeStringify);

export function md(src: string): string {
  return String(processor.processSync(src ?? ''));
}

/** Markdown for single lines: returns inline HTML without the wrapping <p>. */
export function mdInline(src: string): string {
  return md(src).replace(/^<p>([\s\S]*)<\/p>\s*$/, '$1');
}

/** Plain text of Markdown (excerpts, search index, reading time). */
export function plain(src: string): string {
  return (src ?? '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_`~|-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function readingMinutes(src: string): number {
  const words = plain(src).split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}
