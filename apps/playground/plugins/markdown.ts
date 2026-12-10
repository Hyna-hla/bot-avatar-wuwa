// Turns the Markdown docs (docs/<lang>/*.md) into HTML at build time, so the site ships no
// Markdown parser or highlighter. Two ways to import a .md file:
//   import page from 'x.md'        → { title, html, headings }
//   import meta from 'x.md?meta'   → { title, headings }   (small: the sidebar and search)
// Links between docs (`api.md`, `api.md#x`) become site routes (#/docs/api); code blocks are
// highlighted by Shiki with a light and a dark theme (switched by CSS variables).
import type { Plugin } from 'vite';
import { Marked } from 'marked';
import { createHighlighter, type Highlighter } from 'shiki';

export interface DocHeading {
  depth: number;
  id: string;
  text: string;
}

const LANGS = ['vue', 'ts', 'js', 'jsx', 'tsx', 'html', 'css', 'sh', 'json', 'py'];
const THEMES = { light: 'github-light', dark: 'github-dark-default' };

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const plain = (html: string) =>
  html
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
const slugify = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}_-]+/gu, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '') || 'section';

const COPY_ICON =
  '<svg class="i-copy" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2.5"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>' +
  '<svg class="i-check" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

/** The copyable code block markup shared by the docs, the snippets and <CodeBlock>. */
export function codeBlock(inner: string, lang: string) {
  const label = lang ? `<span class="code-lang">${esc(lang)}</span>` : '';
  return `<div class="code-block">${label}<button type="button" class="code-copy" data-copy>${COPY_ICON}</button>${inner}</div>\n`;
}

/** Where a link in docs/<lang>/<page>.md should point on the site. */
function route(href: string, page: string): { href: string; external?: boolean } {
  if (/^[a-z][a-z\d+.-]*:/i.test(href)) return { href, external: true };
  if (href.startsWith('#')) return { href: `#/docs/${page}${href}` };
  const m = href.match(/^(?:\.\/)?([\w-]+)\.md(#.*)?$/);
  if (m) return { href: (m[1] === 'README' ? '#/docs' : `#/docs/${m[1]}`) + (m[2] ?? '') };
  return { href };
}

function render(src: string, page: string, hl: Highlighter) {
  let title = '';
  const headings: DocHeading[] = [];
  const used = new Map<string, number>();
  const md = new Marked({ gfm: true });
  md.use({
    renderer: {
      heading({ tokens, depth }) {
        const inner = this.parser.parseInline(tokens);
        if (depth === 1) {
          title ||= plain(inner);
          return ''; // the page shows the title itself
        }
        let id = slugify(plain(inner));
        const n = used.get(id) ?? 0;
        used.set(id, n + 1);
        if (n) id += '-' + n;
        if (depth <= 3) headings.push({ depth, id, text: plain(inner) });
        return `<h${depth} id="${esc(id)}"><a class="anchor" href="#/docs/${page}#${esc(id)}" aria-hidden="true" tabindex="-1">#</a>${inner}</h${depth}>\n`;
      },
      code({ text, lang }) {
        const l = (lang || '').split(/\s/)[0];
        let html: string;
        try {
          html = hl.codeToHtml(text, { lang: l || 'text', themes: THEMES, defaultColor: false });
        } catch {
          html = hl.codeToHtml(text, { lang: 'text', themes: THEMES, defaultColor: false });
        }
        return codeBlock(html, l);
      },
      link({ href, title: t, tokens }) {
        const r = route(href, page);
        const attrs = (t ? ` title="${esc(t)}"` : '') + (r.external ? ' target="_blank" rel="noopener"' : '');
        return `<a href="${esc(r.href)}"${attrs}>${this.parser.parseInline(tokens)}</a>`;
      },
    },
  });
  const html = (md.parse(src) as string)
    .replace(/<table>/g, '<div class="table-wrap"><table>')
    .replace(/<\/table>/g, '</table></div>')
    // GitHub-style callouts: > [!NOTE] / [!TIP] / [!WARNING] …
    .replace(/<blockquote>\s*<p>\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/g, (_, k: string) => `<blockquote class="callout callout-${k.toLowerCase()}"><p>`);
  return { title, html, headings };
}

export function markdown(): Plugin {
  let hl: Promise<Highlighter> | null = null;
  return {
    name: 'bot-avatar:markdown',
    enforce: 'pre',
    async transform(src, id) {
      const m = id.match(/([^/\\]+)\.md(\?meta)?$/);
      if (!m) return;
      hl ??= createHighlighter({ themes: Object.values(THEMES), langs: LANGS });
      const page = m[1] === 'README' ? '' : m[1];
      const doc = render(src, page, await hl);
      const out = m[2] ? { title: doc.title, headings: doc.headings } : doc;
      return { code: `export default ${JSON.stringify(out)};`, map: null };
    },
  };
}
