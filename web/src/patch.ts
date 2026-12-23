// Changes a page into a newer version of itself.

/**
 * Turns `live`, which was sent as `before`, into `after`, leaving the nodes that
 * did not change alone. Notes in `touched` what it altered inside, and in `added`
 * what is new.
 */
export function patch(live: Node, before: Node, after: Node, touched: Set<Node>, added: Element[]) {
  touched.add(live);
  const liveNodes = [...live.childNodes];
  const oldNodes = [...before.childNodes];
  const newNodes = [...after.childNodes];
  const kept = matchUp(oldNodes.map(source), newNodes.map(source));
  const keptOld = new Set(kept.values());

  let old = 0;
  const removeUntil = (end: number) => {
    while (old < end) liveNodes[old++].remove();
  };
  newNodes.forEach((node, i) => {
    if (kept.has(i)) {
      removeUntil(kept.get(i)!);
      old++;
      return;
    }
    let gapEnd = old;
    while (gapEnd < oldNodes.length && !keptOld.has(gapEnd)) gapEnd++;
    const sameBlock = oldNodes.findIndex((other, j) => j >= old && j < gapEnd && isSameBlock(other, node));
    if (sameBlock !== -1) {
      removeUntil(sameBlock);
      patch(liveNodes[old], oldNodes[old], node, touched, added);
      old++;
    } else {
      const copy = document.importNode(node, true);
      live.insertBefore(copy, liveNodes[old] ?? null);
      if (copy instanceof Element) added.push(copy);
    }
  });
  removeUntil(oldNodes.length);
}

const source = (node: Node) => (node as Element).outerHTML ?? (node as CharacterData).data;

const BLOCKS = 'ul, ol, li, table, thead, tbody, blockquote, details, div, section';

/** Whether two nodes are the same list, table or so, differing only inside. */
function isSameBlock(a: Node, b: Node) {
  return a instanceof Element && a.matches(BLOCKS) && a.cloneNode(false).isEqualNode(b.cloneNode(false));
}

/** Pairs up equal items, in order and as many as possible: new index to old index. */
function matchUp(before: string[], after: string[]) {
  const pairs = new Map<number, number>();
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) {
    pairs.set(start, start++);
  }
  let oldEnd = before.length;
  let newEnd = after.length;
  while (oldEnd > start && newEnd > start && before[oldEnd - 1] === after[newEnd - 1]) {
    pairs.set(--newEnd, --oldEnd);
  }

  // The longest common subsequence of what is left between the two ends.
  const rows = oldEnd - start;
  const columns = newEnd - start;
  // Beyond this it would take too much memory, and little is left to preserve.
  if (rows * columns > 10_000_000) return pairs;
  const width = columns + 1;
  const longest = new Uint32Array((rows + 1) * width);
  for (let i = rows - 1; i >= 0; i--) {
    for (let j = columns - 1; j >= 0; j--) {
      longest[i * width + j] =
        before[start + i] === after[start + j]
          ? longest[(i + 1) * width + j + 1] + 1
          : Math.max(longest[(i + 1) * width + j], longest[i * width + j + 1]);
    }
  }
  for (let i = 0, j = 0; i < rows && j < columns; ) {
    if (before[start + i] === after[start + j]) pairs.set(start + j++, start + i++);
    else if (longest[(i + 1) * width + j] >= longest[i * width + j + 1]) i++;
    else j++;
  }
  return pairs;
}
