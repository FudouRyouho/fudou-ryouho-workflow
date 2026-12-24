const PREFIX = 'fudou-ryouho-workflow';

export const openMarker = (id) => `<!-- ${PREFIX}:${id} -->`;
export const closeMarker = (id) => `<!-- /${PREFIX}:${id} -->`;

const indexesOf = (lines, marker) =>
  lines.flatMap((line, i) => (line.trim() === marker ? [i] : []));

/**
 * Replace (or append, or remove when content is empty) the block of `id`.
 * Content outside the markers is never touched. Malformed markers are refused.
 */
export function injectSection(existing, id, content, file) {
  const where = file ? `${file}: ` : '';
  const open = openMarker(id);
  const close = closeMarker(id);
  const body = content.replace(/\r\n/g, '\n').trim();
  if (body.includes(open) || body.includes(close)) {
    throw new Error(`Rule content must not contain the marker strings for "${id}".`);
  }

  const eol = existing.includes('\r\n') ? '\r\n' : '\n';
  // Each line keeps its own ending: only the lines of the block are ours.
  const parts = existing.split(/(\r?\n)/);
  const lines = [];
  for (let i = 0; i < parts.length; i += 2) lines.push({ text: parts[i], end: parts[i + 1] ?? '' });
  const texts = lines.map((line) => line.text);
  const opens = indexesOf(texts, open);
  const closes = indexesOf(texts, close);

  if (opens.length > 1 || closes.length > 1) throw new Error(`${where}Duplicate markers for "${id}".`);
  if (opens.length !== closes.length) throw new Error(`${where}Orphan marker for "${id}" (unbalanced).`);
  if (opens.length === 1 && closes[0] < opens[0]) throw new Error(`${where}Markers for "${id}" are out of order.`);

  const block = body === '' ? [] : [open, ...body.split('\n'), close];
  const ours = (end) => block.map((text) => ({ text, end }));
  let out;
  if (opens.length === 1) {
    const added = ours(lines[opens[0]].end || eol);
    if (added.length) added.at(-1).end = lines[closes[0]].end;
    out = [...lines.slice(0, opens[0]), ...added, ...lines.slice(closes[0] + 1)];
    if (block.length === 0) {
      const at = opens[0];
      if (out[at - 1]?.text === '' && (at >= out.length || out[at].text === '')) out.splice(at - 1, 1);
    }
  } else {
    if (block.length === 0) return existing;
    const kept = [...lines];
    while (kept.length && kept.at(-1).text.trim() === '') kept.pop();
    const before = kept.length ? [...kept.slice(0, -1), { ...kept.at(-1), end: kept.at(-1).end || eol }, { text: '', end: eol }] : [];
    out = [...before, ...ours(eol), { text: '', end: '' }];
  }
  return out.map(({ text, end }, i) => (i < out.length - 1 ? text + (end || eol) : text)).join('');
}
