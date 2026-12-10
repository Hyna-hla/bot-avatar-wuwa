// The docs: Markdown files in /docs/<lang>/, rendered at build time (plugins/markdown.ts).
// Titles and headings (`?meta`) are bundled for the sidebar and search; the page bodies are
// loaded when opened.
import type { Lang, MsgKey } from '../i18n';

export interface DocHeading {
  depth: number;
  id: string;
  text: string;
}
export interface DocMeta {
  title: string;
  headings: DocHeading[];
}
export interface DocPage extends DocMeta {
  html: string;
}

const DIR = '../../../../docs/';
// (each folder's README.md is the index for browsing on GitHub; the site has its sidebar)
const bodies = import.meta.glob<DocPage>(['../../../../docs/*/*.md', '!**/README.md'], { import: 'default' });
const metas = import.meta.glob<DocMeta>(['../../../../docs/*/*.md', '!**/README.md'], { import: 'default', query: '?meta', eager: true });

export const DOC_GROUPS: { title: MsgKey; pages: string[] }[] = [
  { title: 'docs.groups.guide', pages: ['getting-started', 'api', 'expressions', 'maker'] },
  { title: 'docs.groups.deep', pages: ['how-it-works', 'rig'] },
  { title: 'docs.groups.dev', pages: ['development', 'pitfalls'] },
];
export const DOC_PAGES = DOC_GROUPS.flatMap((g) => g.pages);

export const docMeta = (lang: Lang, page: string): DocMeta | undefined => metas[`${DIR}${lang}/${page}.md`];

export function loadDoc(lang: Lang, page: string): Promise<DocPage> | null {
  const load = bodies[`${DIR}${lang}/${page}.md`];
  return load ? load() : null;
}
