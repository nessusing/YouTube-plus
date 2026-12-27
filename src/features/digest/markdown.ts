// The little Markdown the reports use, as DOM nodes (F-27-AC11). Never HTML
// strings: the text comes from a model that read someone else's video.

type Block = HTMLElement;

function inline(text: string): (Node | string)[] {
  const out: (Node | string)[] = [];
  const re = /(\*\*|__)(.+?)\1|(\*|_)(?=\S)(.+?)(?<=\S)\3(?!\w)|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/(?:[^\s()]|\([^\s()]*\))+)\)/g;
  let from = 0;
  for (const m of text.matchAll(re)) {
    // snake_case is not emphasis
    if (m[3] === '_' && /\w/.test(text[m.index - 1] ?? '')) continue;
    out.push(text.slice(from, m.index));
    from = m.index + m[0].length;
    const el = document.createElement(m[2] !== undefined ? 'strong' : m[4] !== undefined ? 'em' : m[5] !== undefined ? 'code' : 'a');
    if (m[5] !== undefined) el.textContent = m[5];
    else el.append(...inline(m[2] ?? m[4] ?? m[6]!));
    if (el instanceof HTMLAnchorElement) Object.assign(el, { href: m[7], target: '_blank', rel: 'noopener' });
    out.push(el);
  }
  out.push(text.slice(from));
  return out.filter((x) => x !== '');
}

const make = (tag: string, text?: string): Block => {
  const el = document.createElement(tag);
  if (text !== undefined) el.append(...inline(text));
  return el;
};

const ITEM = /^(\s*)(?:[-*•+]|(\d+)[.)、])\s+(.*)$/;
const RULE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
const cells = (l: string) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

function list(lines: string[]): Block[] {
  const roots: Block[] = [];
  const open: { indent: number; el: Block }[] = [];
  for (const l of lines) {
    const m = ITEM.exec(l);
    if (!m) {
      const last = open.at(-1)?.el.lastElementChild;
      last?.append(' ', ...inline(l.trim()));
      continue;
    }
    const indent = m[1]!.replace(/\t/g, '    ').length;
    while (open.length && open.at(-1)!.indent > indent) open.pop();
    if (!open.length || open.at(-1)!.indent < indent) {
      const el = make(m[2] ? 'ol' : 'ul');
      const parent = open.at(-1)?.el.lastElementChild;
      if (parent) parent.append(el);
      else roots.push(el);
      open.push({ indent, el });
    }
    open.at(-1)!.el.append(make('li', m[3]));
  }
  return roots;
}

function table(lines: string[]): Block {
  const wrap = make('div');
  wrap.className = 'scroll';
  const el = make('table');
  for (const [i, l] of lines.entries()) {
    if (i === 1) continue;
    const tr = make('tr');
    tr.append(...cells(l).map((c) => make(i ? 'td' : 'th', c)));
    el.append(tr);
  }
  wrap.append(el);
  return wrap;
}

/** Headings start at h2: the page has its own h1. */
export function renderMarkdown(md: string): Block[] {
  const out: Block[] = [];
  const lines = md.replace(/\r/g, '').split('\n');
  const take = (ok: (l: string) => boolean): string[] => {
    const got: string[] = [];
    while (lines.length && ok(lines[0]!)) got.push(lines.shift()!);
    return got;
  };
  while (lines.length) {
    const l = lines[0]!;
    const h = /^(#{1,6})\s+(.*?)\s*#*$/.exec(l);
    if (!l.trim()) lines.shift();
    else if (h) {
      lines.shift();
      out.push(make(`h${Math.min(4, Math.max(2, h[1]!.length))}`, h[2]));
    } else if (RULE.test(l)) {
      lines.shift();
      out.push(make('hr'));
    } else if (/^\s*>/.test(l)) {
      const q = make('blockquote');
      q.append(...renderMarkdown(take((x) => /^\s*>/.test(x)).map((x) => x.replace(/^\s*>\s?/, '')).join('\n')));
      out.push(q);
    } else if (/^\s*\|/.test(l) && /^\s*\|[\s:|-]+$/.test(lines[1] ?? '')) out.push(table(take((x) => /^\s*\|/.test(x))));
    else if (ITEM.test(l)) out.push(...list(take((x) => ITEM.test(x) || (/^\s+\S/.test(x)))));
    else out.push(make('p', [lines.shift()!, ...take((x) => !!x.trim() && !/^\s*(?:#{1,6}\s|>|\|)/.test(x) && !ITEM.test(x) && !RULE.test(x))].map((x) => x.trim()).join(' ')));
  }
  return out;
}
