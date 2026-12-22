// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { renderMarkdown } from '@/features/digest/markdown';

const html = (md: string) => {
  const box = document.createElement('div');
  box.append(...renderMarkdown(md));
  return box.innerHTML;
};

describe('report Markdown', () => {
  it('F-27-AC11 headings, paragraphs, bullets and numbers; headings start at h2', () => {
    expect(html('# A\ntext\nmore\n\n- one\n- **two**\n\n1. first\n2. second')).toBe('<h2>A</h2><p>text more</p><ul><li>one</li><li><strong>two</strong></li></ul><ol><li>first</li><li>second</li></ol>');
  });

  it('F-27-AC11 what the Reports feature adds: nested lists, tables, quotes, rules', () => {
    expect(html('* a\n  * b\n    * c\n* d')).toBe('<ul><li>a<ul><li>b<ul><li>c</li></ul></li></ul></li><li>d</li></ul>');
    expect(html('| x | y |\n| :--- | --- |\n| 1 | 2 |')).toBe('<div class="scroll"><table><tr><th>x</th><th>y</th></tr><tr><td>1</td><td>2</td></tr></table></div>');
    expect(html('> said\n\n---')).toBe('<blockquote><p>said</p></blockquote><hr>');
  });

  it('F-27-AC11 text from the model never becomes markup', () => {
    expect(html('<img src=x onerror=alert(1)> **<b>**')).toBe('<p>&lt;img src=x onerror=alert(1)&gt; <strong>&lt;b&gt;</strong></p>');
    expect(html('[x](javascript:alert(1))')).not.toContain('<a');
    expect(html('snake_case_name and 2*3*4')).toBe('<p>snake_case_name and 2*3*4</p>');
  });
});
