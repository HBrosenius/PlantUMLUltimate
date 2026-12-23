/**
 * The WBS and mindmap drawings write one `<text>` element for each word and each space. Finds the one line of them
 * that reads as `label`: neighbouring elements with the same baseline, which a node's box always separates from the
 * next node's. Nothing when no line or more than one reads so.
 */
export function findTextRun(root: Element, label: string): SVGElement[] {
  const wanted = label.replace(/\s+/g, "");
  const found: SVGElement[][] = [];
  const seen = new Set<Element>();
  for (const first of root.querySelectorAll<SVGElement>("text")) {
    if (seen.has(first)) continue;
    const run = [first];
    for (let next = first.nextElementSibling; next; next = next.nextElementSibling) {
      if (next.localName !== "text" || next.getAttribute("y") !== first.getAttribute("y")) break;
      run.push(next as SVGElement);
    }
    run.forEach((element) => seen.add(element));
    const text = run.map((element) => element.textContent ?? "").join("");
    if (wanted && text.replace(/\s+/g, "") === wanted) found.push(run);
  }
  return found.length === 1 ? found[0]! : [];
}
