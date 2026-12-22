import type { ReactNode } from 'react';

/**
 * The small Markdown subset legal documents use: headings, paragraphs, lists, bold, italics and links. It
 * builds React elements, never HTML strings, so a document can't inject markup.
 */
function inline(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const pattern = /\*\*(.+?)\*\*|\*(.+?)\*|\[([^\]]+)\]\(((?:https?:\/\/|mailto:|\/)[^\s)]+)\)/g;
  let last = 0;
  for (const m of text.matchAll(pattern)) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    if (m[1]) parts.push(<strong key={m.index}>{m[1]}</strong>);
    else if (m[2]) parts.push(<em key={m.index}>{m[2]}</em>);
    else parts.push(<a key={m.index} href={m[4]}>{m[3]}</a>);
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

const BULLET = /^\s*[-*]\s+/;
const NUMBER = /^\s*\d+[.)]\s+/;

export function Markdown({ source }: { source: string }) {
  const blocks = source.replace(/\r\n?/g, '\n').split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  const out: ReactNode[] = [];
  blocks.forEach((block, i) => {
    let lines = block.split('\n');
    const heading = /^(#{1,6})\s+(.+)$/.exec(lines[0]!);
    if (heading) {
      out.push(heading[1]!.length <= 2 ? <h2 key={`${i}h`}>{inline(heading[2]!)}</h2> : <h3 key={`${i}h`}>{inline(heading[2]!)}</h3>);
      lines = lines.slice(1);
    }
    if (!lines.length) return;
    const list = [BULLET, NUMBER].find((p) => p.test(lines[0]!));
    if (list) {
      const items: string[] = [];
      for (const line of lines) {
        if (list.test(line)) items.push(line.replace(list, ''));
        else items[items.length - 1] += ` ${line.trim()}`;
      }
      const children = items.map((t, n) => <li key={n}>{inline(t)}</li>);
      out.push(list === BULLET ? <ul key={i}>{children}</ul> : <ol key={i}>{children}</ol>);
    } else out.push(<p key={i}>{inline(lines.join(' '))}</p>);
  });
  return (
    <div className="space-y-4 [&_a]:text-navy [&_a]:underline [&_a]:underline-offset-4 [&_h2]:pt-5 [&_h2]:text-[22px] [&_h2]:leading-[30px] [&_h3]:pt-2 [&_h3]:text-lg [&_ol]:list-decimal [&_ol]:space-y-1.5 [&_ol]:pl-6 [&_strong]:font-semibold [&_strong]:text-navy [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:pl-6">
      {out}
    </div>
  );
}
