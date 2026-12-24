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
  const lines = existing.replace(/\r\n/g, '\n').split('\n');
  const opens = indexesOf(lines, open);
  const closes = indexesOf(lines, close);

  if (opens.length > 1 || closes.length > 1) throw new Error(`${where}Duplicate markers for "${id}".`);
  if (opens.length !== closes.length) throw new Error(`${where}Orphan marker for "${id}" (unbalanced).`);
  if (opens.length === 1 && closes[0] < opens[0]) throw new Error(`${where}Markers for "${id}" are out of order.`);

  const block = body === '' ? [] : [open, ...body.split('\n'), close];
  let out;
  if (opens.length === 1) {
    out = [...lines.slice(0, opens[0]), ...block, ...lines.slice(closes[0] + 1)];
    if (block.length === 0) {
      const at = opens[0];
      if (out[at - 1] === '' && (at >= out.length || out[at] === '')) out.splice(at - 1, 1);
    }
  } else {
    if (block.length === 0) return existing;
    const trimmed = existing.replace(/\r\n/g, '\n').replace(/\s+$/, '');
    out = (trimmed === '' ? [] : [...trimmed.split('\n'), '']).concat(block, ['']);
  }
  return out.join('\n').replace(/\n/g, eol);
}
