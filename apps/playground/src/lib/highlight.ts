// A very small highlighter for the code the site generates at runtime (the playground's tag,
// the maker's embed snippet): comments, tags, attribute names and strings. The docs and the
// static snippets are highlighted by Shiki at build time instead.
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const span = (cls: string, s: string) => `<span class="tk-${cls}">${esc(s)}</span>`;

const RE = /(<!--[\s\S]*?-->|\/\/[^\n]*)|("[^"\n]*"|'[^'\n]*')|(<\/?)([A-Za-z][\w-]*)|(\s)([:@]?[A-Za-z][\w.-]*)(?==)|(\/?>)/g;

export function highlightMarkup(code: string): string {
  let out = '';
  let last = 0;
  for (const m of code.matchAll(RE)) {
    out += esc(code.slice(last, m.index));
    const [all, comment, str, open, tag, space, attr, close] = m;
    if (comment) out += span('comment', comment);
    else if (str) out += span('str', str);
    else if (tag) out += span('punct', open) + span('tag', tag);
    else if (attr) out += esc(space) + span('attr', attr);
    else if (close) out += span('punct', close);
    else out += esc(all);
    last = m.index! + all.length;
  }
  return out + esc(code.slice(last));
}
