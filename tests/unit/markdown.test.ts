import { describe, expect, it } from 'vitest';
import { md, mdInline, plain, readingMinutes } from '../../src/lib/markdown.ts';
import { externalImages } from '../../scripts/lib/validate.mjs';

describe('md: the single sanitised Markdown pipeline', () => {
  it('drops raw HTML, scripts, iframes and event handlers', () => {
    const html = md(
      'Hello <script>alert(1)</script> <img src=x onerror=alert(1)> <iframe src="https://evil.example"></iframe>',
    );
    expect(html).not.toMatch(/<script|<iframe|<img|onerror/i);
  });

  it('removes javascript: and data: link targets', () => {
    const html = md('[click](javascript:alert(1)) and [data](data:text/html;base64,AAAA)');
    expect(html).not.toMatch(/href="(?:javascript|data):/i);
  });

  it('opens external links safely and leaves mailto links alone', () => {
    const external = md('[a](https://example.org)');
    expect(external).toContain('rel="noopener noreferrer"');
    expect(external).toContain('target="_blank"');
    expect(md('[a](mailto:hello@example.org)')).not.toContain('target=');
  });

  it('gives headings stable, unique ids', () => {
    const html = md('## Our Principles\n\n## Our Principles\n\n### Café Société');
    expect(html).toContain('<h2 id="our-principles">');
    expect(html).toContain('<h2 id="our-principles-2">');
    expect(html).toContain('id="cafe-societe"');
  });

  it('lazy-loads images', () => {
    const html = md('![Alt text](/uploads/a.png)');
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('alt="Alt text"');
  });

  it('never loads an image from another host: the description is kept instead', () => {
    const html = md('![A chart](https://images.example.com/a.png) ![B](//images.example.com/b.png)');
    expect(html).not.toContain('<img');
    expect(html).toContain('A chart');
  });

  it('turns an image title into a figure caption', () => {
    const html = md('![Alt text](/uploads/a.png "A caption")');
    expect(html).toContain('<figcaption>A caption</figcaption>');
    expect(html).not.toContain('title=');
  });

  it('does not nest <figure> inside <p>', () => {
    const html = md('![Alt text](/uploads/a.png "A caption")');
    expect(html).not.toMatch(/<p>/);
    expect(html.match(/<figure>/g)).toHaveLength(1);
  });

  it.each([
    'Before ![a](/uploads/a.png "t") after.',
    '[![a](/uploads/a.png "t")](https://example.org/)',
    '*![a](/uploads/a.png "t")*',
  ])('keeps a picture among words or inside a link as a plain image: %s', (source) => {
    const html = md(source);
    expect(html).not.toContain('<figure>');
    expect(html).toContain('title="t"');
  });

  it('gives a picture in a list or a quotation its caption, outside any paragraph', () => {
    expect(md('- ![a](/uploads/a.png "A caption")')).toMatch(/<li><figure>/);
    expect(md('> ![a](/uploads/a.png "A caption")')).toMatch(/<blockquote>\s*<figure>/);
  });

  it('escapes markup written in a caption', () => {
    expect(md('![a](/uploads/a.png "<script>x</script>")')).not.toContain('<script');
  });
});

describe('content validation: images on another host are reported to the editor', () => {
  it('finds inline and reference-style images, and leaves local ones alone', () => {
    const source =
      '![a](https://images.example.com/a.png) ![b][ref] ![c](/uploads/c.png)\n\n[ref]: //images.example.com/b.png';
    expect(externalImages(source)).toEqual(['https://images.example.com/a.png', '//images.example.com/b.png']);
  });
});

describe('mdInline, plain, readingMinutes', () => {
  it('renders inline Markdown without the wrapping paragraph', () => {
    expect(mdInline('Curiosity *Beyond* Boundaries.')).toBe('Curiosity <em>Beyond</em> Boundaries.');
  });
  it('reduces Markdown to plain text', () => {
    expect(plain('## Title\n\n**bold** [link](/x) ![img](/a.png)')).toBe('Title bold link');
  });
  it('estimates reading time with a one-minute floor', () => {
    expect(readingMinutes('')).toBe(1);
    expect(readingMinutes('word '.repeat(450))).toBe(2);
  });
});
