/// <reference types="vite/client" />

declare module '@bot-avatar/core/rin' {}

/** A Markdown file, rendered at build time by plugins/markdown.ts. */
declare module '*.md' {
  const doc: { title: string; html: string; headings: { depth: number; id: string; text: string }[] };
  export default doc;
}
declare module '*.md?meta' {
  const meta: { title: string; headings: { depth: number; id: string; text: string }[] };
  export default meta;
}
