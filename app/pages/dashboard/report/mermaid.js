// Diagrams as Mermaid text, to paste into a README or an issue.
//
// Mermaid reads a good deal of punctuation as syntax, so node ids are
// replaced by n0, n1, … and every label is quoted, with the characters that
// would end the quote or start an entity written as entities.

function quoted(text) {
  const escaped = String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[#"<>]/g, (ch) => ({ '#': '#35;', '"': '#quot;', '<': '#lt;', '>': '#gt;' }[ch]));
  return `"${escaped}"`;
}

/**
 * @param nodes     [{ id, label }]
 * @param edges     [{ source, target, label? }]
 * @param direction 'TB' or 'LR'
 */
export function toMermaid(nodes, edges, direction = 'TB') {
  const names = new Map(nodes.map((node, index) => [node.id, `n${index}`]));
  const lines = [`flowchart ${direction}`];
  for (const node of nodes) {
    lines.push(`  ${names.get(node.id)}[${quoted(node.label)}]`);
  }
  for (const edge of edges) {
    const from = names.get(edge.source);
    const to = names.get(edge.target);
    if (from === undefined || to === undefined) continue;
    const label = edge.label === undefined || edge.label === null || edge.label === '' ? '' : `|${quoted(edge.label)}|`;
    lines.push(`  ${from} -->${label} ${to}`);
  }
  return `${lines.join('\n')}\n`;
}

/** Put text on the clipboard. Resolves to whether it worked. */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // No clipboard permission (a page that is not on localhost or https): fall back to a selection.
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    let done = false;
    try {
      done = document.execCommand('copy');
    } catch {
      done = false;
    }
    area.remove();
    return done;
  }
}
