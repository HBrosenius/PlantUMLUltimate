/**
 * What a card, column or sub-item is called in a review message: its first line without PlantUML markup. Written as
 * a scan, not with patterns that strip tags.
 */

const MAX_NAME = 40;
/** A tag or link longer than this is text. */
const MAX_TAG = 200;
const TAGS = ["b", "i", "u", "s", "w", "del", "strike", "plain", "sub", "sup", "color", "size", "back", "font", "img"];
const PAIRS = ["**", "//", "__", "--", "~~", '""'];

function isTag(body: string): boolean {
  if (body.startsWith("&") || body.startsWith("$") || body.startsWith("#")) return true;
  const name = body.startsWith("/") ? body.slice(1) : body;
  let end = 0;
  while (end < name.length && name[end] !== ":" && name[end] !== " " && name[end] !== "=") end += 1;
  return TAGS.includes(name.slice(0, end).toLowerCase());
}

function withoutTags(text: string): string {
  let result = "";
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at]!;
    if (char === "<") {
      const close = text.slice(at + 1, at + MAX_TAG).indexOf(">");
      if (close >= 0 && isTag(text.slice(at + 1, at + 1 + close))) {
        at += close + 1;
        continue;
      }
    } else if (char === "[" && text[at + 1] === "[") {
      const close = text.slice(at + 2, at + MAX_TAG).indexOf("]]");
      if (close >= 0) {
        const link = text.slice(at + 2, at + 2 + close);
        const space = link.indexOf(" ");
        result += space < 0 ? link : link.slice(space + 1);
        at += close + 3;
        continue;
      }
    }
    result += char;
  }
  return result;
}

/** Removes a mark only where it comes twice, so `a -- b` and a web address stay as written. */
function withoutPair(text: string, mark: string): string {
  const parts: string[] = [];
  let from = 0;
  for (let at = text.indexOf(mark); at >= 0; at = text.indexOf(mark, at + mark.length)) {
    if (mark === "//" && text[at - 1] === ":") continue;
    parts.push(text.slice(from, at));
    from = at + mark.length;
  }
  parts.push(text.slice(from));
  if (parts.length < 3) return text;
  const odd = parts.length % 2 === 0;
  const tail = odd ? `${mark}${parts.pop()!}` : "";
  return `${parts.join("")}${tail}`;
}

export const plainLine = (line: string) => PAIRS.reduce(withoutPair, withoutTags(line)).trim();

/** The first line as it is drawn. */
export const drawnName = (text: string) => plainLine(text.split("\n", 1)[0]!);

export function shortened(text: string): string {
  const characters = [...text];
  return characters.length > MAX_NAME
    ? `${characters
        .slice(0, MAX_NAME - 1)
        .join("")
        .trimEnd()}…`
    : text;
}

export const shortName = (text: string) => shortened(drawnName(text));
