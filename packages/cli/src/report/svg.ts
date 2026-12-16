/**
 * Node-side handling of the rendered SVG before it goes into the report (B6 R3).
 *
 * The SVG has already been through the app's own sanitiser (`apps/web/src/render/sanitize-svg.ts`, DOMPurify), which
 * runs in the render harness and again in the report builder. This module does what that sanitiser does not and a
 * static report needs: make element ids unique per embedded picture (two SVGs share one HTML page), turn hyperlinks
 * to other documents into plain text, and refuse anything that should never be in a report. It works on tags and
 * attributes found by a single left-to-right scan; no regular expression is applied to the input, so its running
 * time is linear in the size of the SVG.
 */

interface Attribute {
  name: string;
  value: string;
  /** Position of the whole attribute (name, `=` and value) in the SVG text. */
  start: number;
  end: number;
  /** Position of the value, without quotes. */
  valueStart: number;
  valueEnd: number;
}

interface Tag {
  name: string;
  closing: boolean;
  start: number;
  end: number;
  attributes: Attribute[];
}

const isSpace = (character: string | undefined) =>
  character === " " || character === "\n" || character === "\t" || character === "\r" || character === "\f";

/** Reads one tag starting at `start` (the `<`). Returns undefined for malformed text. */
function readTag(text: string, start: number): Tag | undefined {
  let index = start + 1;
  const closing = text[index] === "/";
  if (closing) index += 1;
  const nameStart = index;
  while (index < text.length && !isSpace(text[index]) && text[index] !== ">" && text[index] !== "/") index += 1;
  const name = text.slice(nameStart, index).toLowerCase();
  if (!name) return undefined;
  const attributes: Attribute[] = [];
  for (;;) {
    while (index < text.length && (isSpace(text[index]) || text[index] === "/")) index += 1;
    if (index >= text.length) return undefined;
    if (text[index] === ">") return { name, closing, start, end: index + 1, attributes };
    const attributeStart = index;
    while (index < text.length && !isSpace(text[index]) && text[index] !== "=" && text[index] !== ">") index += 1;
    const attributeName = text.slice(attributeStart, index);
    if (!attributeName) return undefined;
    let cursor = index;
    while (isSpace(text[cursor])) cursor += 1;
    if (text[cursor] !== "=") {
      attributes.push({
        name: attributeName,
        value: "",
        start: attributeStart,
        end: index,
        valueStart: index,
        valueEnd: index,
      });
      continue;
    }
    cursor += 1;
    while (isSpace(text[cursor])) cursor += 1;
    const quote = text[cursor];
    let valueStart: number;
    let valueEnd: number;
    if (quote === '"' || quote === "'") {
      valueStart = cursor + 1;
      valueEnd = text.indexOf(quote, valueStart);
      if (valueEnd === -1) return undefined;
      index = valueEnd + 1;
    } else {
      valueStart = cursor;
      while (cursor < text.length && !isSpace(text[cursor]) && text[cursor] !== ">") cursor += 1;
      valueEnd = cursor;
      index = cursor;
    }
    attributes.push({
      name: attributeName,
      value: text.slice(valueStart, valueEnd),
      start: attributeStart,
      end: index,
      valueStart,
      valueEnd,
    });
  }
}

/** Every element tag, in order. Comments, CDATA, processing instructions and declarations are skipped. */
function* scanTags(text: string): Generator<Tag, void, undefined> {
  let index = text.indexOf("<");
  while (index !== -1) {
    let next: number;
    if (text.startsWith("<!--", index)) {
      const close = text.indexOf("-->", index + 4);
      next = close === -1 ? -1 : close + 3;
    } else if (text.startsWith("<![CDATA[", index)) {
      const close = text.indexOf("]]>", index + 9);
      next = close === -1 ? -1 : close + 3;
    } else if (text.startsWith("<?", index)) {
      const close = text.indexOf("?>", index + 2);
      next = close === -1 ? -1 : close + 2;
    } else if (text.startsWith("<!", index)) {
      const close = text.indexOf(">", index + 2);
      next = close === -1 ? -1 : close + 1;
    } else {
      const tag = readTag(text, index);
      if (!tag) return;
      yield tag;
      next = tag.end;
    }
    if (next === -1) return;
    index = text.indexOf("<", next);
  }
}

const FORBIDDEN_TAGS: ReadonlySet<string> = new Set([
  "script",
  "foreignobject",
  "iframe",
  "object",
  "embed",
  "style",
  "animate",
  "set",
  "animatetransform",
  "animatemotion",
  "handler",
  "listener",
]);

/** The only images a diagram may embed: inline raster data (the same rule as the app's sanitiser). */
const IMAGE_DATA_PREFIXES = ["data:image/png;base64,", "data:image/jpeg;base64,", "data:image/gif;base64,"];

function isInlineImage(value: string): boolean {
  const lower = value.trim().toLowerCase();
  if (!(IMAGE_DATA_PREFIXES.some((prefix) => lower.startsWith(prefix)) || lower.startsWith("data:image/webp;base64,")))
    return false;
  const comma = lower.indexOf(",");
  for (let index = comma + 1; index < lower.length; index += 1) {
    const code = lower.charCodeAt(index);
    const ok =
      (code >= 97 && code <= 122) ||
      (code >= 48 && code <= 57) ||
      code === 43 ||
      code === 47 ||
      code === 61 ||
      isSpace(lower[index]);
    if (!ok) return false;
  }
  return true;
}

const isHref = (name: string) => name === "href" || name === "xlink:href";

/**
 * Why this SVG must not be embedded, or undefined when it is acceptable. This is a second line of defence behind
 * the sanitiser: it accepts only an `<svg>` document without scripts, event handlers, foreign content, animation or
 * references that leave the picture.
 */
export function svgProblem(svg: string): string | undefined {
  let first = true;
  let depth = 0;
  for (const tag of scanTags(svg)) {
    if (first) {
      if (tag.name !== "svg" || tag.closing) return "the picture is not an SVG document";
      first = false;
    }
    if (tag.closing) {
      depth -= 1;
      continue;
    }
    depth += 1;
    if (FORBIDDEN_TAGS.has(tag.name)) return `contains a <${tag.name}> element`;
    for (const attribute of tag.attributes) {
      const name = attribute.name.toLowerCase();
      if (name.startsWith("on")) return "contains an event handler attribute";
      if (name === "srcdoc") return "contains a srcdoc attribute";
      if (isHref(name)) {
        const target = attribute.value.trim();
        const image = tag.name === "image" || tag.name === "feimage";
        const allowed = image ? isInlineImage(target) : target.startsWith("#");
        if (!allowed) return "contains a reference that leaves the picture";
      }
      if (hasExternalUrl(attribute.value)) return "contains a url() reference that leaves the picture";
    }
  }
  if (first) return "the picture is empty";
  if (depth < 0) return "the picture is not well formed";
  return undefined;
}

const isHexDigit = (character: string | undefined) => character !== undefined && /^[0-9a-f]$/i.test(character);

function fromCodePoint(code: number): string {
  return code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff) ? "\ufffd" : String.fromCodePoint(code);
}

/** Decodes numeric character references (`&#114;`, `&#x72;`, semicolon optional as in HTML) in one linear pass. */
function decodeNumericReferences(value: string): string {
  let out = "";
  let index = 0;
  while (index < value.length) {
    if (value[index] === "&" && value[index + 1] === "#") {
      let cursor = index + 2;
      const hex = value[cursor] === "x" || value[cursor] === "X";
      if (hex) cursor += 1;
      const digitsStart = cursor;
      while (cursor - digitsStart < 8 && (hex ? isHexDigit(value[cursor]) : /^[0-9]$/.test(value[cursor] ?? "")))
        cursor += 1;
      if (cursor > digitsStart) {
        out += fromCodePoint(Number.parseInt(value.slice(digitsStart, cursor), hex ? 16 : 10));
        index = value[cursor] === ";" ? cursor + 1 : cursor;
        continue;
      }
    }
    out += value[index];
    index += 1;
  }
  return out;
}

/** Resolves CSS escapes (`\72`, `\000072 `, `\r`) in one linear pass. */
function decodeCssEscapes(value: string): string {
  let out = "";
  let index = 0;
  while (index < value.length) {
    if (value[index] !== "\\" || index + 1 >= value.length) {
      out += value[index];
      index += 1;
      continue;
    }
    let cursor = index + 1;
    if (isHexDigit(value[cursor])) {
      const start = cursor;
      while (cursor - start < 6 && isHexDigit(value[cursor])) cursor += 1;
      out += fromCodePoint(Number.parseInt(value.slice(start, cursor), 16));
      if (value[cursor] === "\r" && value[cursor + 1] === "\n") cursor += 2;
      else if (isSpace(value[cursor])) cursor += 1;
    } else {
      if (value[cursor] !== "\n") out += value[cursor];
      cursor += 1;
    }
    index = cursor;
  }
  return out;
}

/** True when a `url(...)` in the value points anywhere other than `#id`, however its characters are spelled. */
function hasExternalUrl(value: string): boolean {
  const lower = decodeCssEscapes(decodeNumericReferences(value)).toLowerCase();
  let index = lower.indexOf("url(");
  while (index !== -1) {
    let cursor = index + 4;
    while (isSpace(lower[cursor]) || lower[cursor] === '"' || lower[cursor] === "'") cursor += 1;
    if (lower[cursor] !== "#") return true;
    index = lower.indexOf("url(", cursor);
  }
  return false;
}

interface Edit {
  start: number;
  end: number;
  text: string;
}

function applyEdits(text: string, edits: Edit[]): string {
  let result = "";
  let cursor = 0;
  for (const edit of edits.sort((a, b) => a.start - b.start)) {
    result += text.slice(cursor, edit.start) + edit.text;
    cursor = edit.end;
  }
  return result + text.slice(cursor);
}

/** Prefixes the target of each `url(#id)` in a value. */
function prefixUrls(value: string, prefix: string): string {
  let result = "";
  let cursor = 0;
  const lower = value.toLowerCase();
  let index = lower.indexOf("url(");
  while (index !== -1) {
    let at = index + 4;
    while (isSpace(value[at]) || value[at] === '"' || value[at] === "'") at += 1;
    if (value[at] === "#") {
      result += value.slice(cursor, at + 1) + prefix;
      cursor = at + 1;
    }
    index = lower.indexOf("url(", at);
  }
  return result + value.slice(cursor);
}

const ID_LIST_ATTRIBUTES: ReadonlySet<string> = new Set(["aria-labelledby", "aria-describedby", "aria-controls"]);

/**
 * Makes the picture safe to share a page with other pictures: every `id` and every reference to one gets `prefix`,
 * and a hyperlink (`<a href>`) to anything but a place in the same picture loses its link (the report is a static
 * record, and the text of the link stays). Call `svgProblem` first or after; this does not validate.
 */
export function embedSvg(svg: string, prefix: string): string {
  const edits: Edit[] = [];
  for (const tag of scanTags(svg)) {
    if (tag.closing) continue;
    for (const attribute of tag.attributes) {
      const name = attribute.name.toLowerCase();
      if (name === "id") {
        edits.push({ start: attribute.valueStart, end: attribute.valueEnd, text: prefix + attribute.value });
      } else if (isHref(name)) {
        const target = attribute.value.trim();
        if (target.startsWith("#")) {
          edits.push({ start: attribute.valueStart, end: attribute.valueEnd, text: `#${prefix}${target.slice(1)}` });
        } else if (tag.name === "a") {
          edits.push({ start: attribute.start, end: attribute.end, text: "" });
        }
      } else if (ID_LIST_ATTRIBUTES.has(name)) {
        const text = attribute.value
          .split(" ")
          .map((id) => (id ? prefix + id : id))
          .join(" ");
        edits.push({ start: attribute.valueStart, end: attribute.valueEnd, text });
      } else if (attribute.value.toLowerCase().includes("url(")) {
        edits.push({ start: attribute.valueStart, end: attribute.valueEnd, text: prefixUrls(attribute.value, prefix) });
      } else if (tag.name === "a" && name === "target") {
        edits.push({ start: attribute.start, end: attribute.end, text: "" });
      }
    }
  }
  return applyEdits(svg, edits);
}
