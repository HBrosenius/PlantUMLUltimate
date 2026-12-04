#!/usr/bin/env node
// Refreshes the bundled Bootstrap Icons (the PlantUML stdlib's `bootstrap` set, MIT) from a pinned commit of
// plantuml/plantuml-stdlib:
//   node scripts/update-bootstrap-stdlib.mjs
// The stdlib ships the whole set as one 1 MB include file (`stdlib/bootstrap<version>/bootstrap.puml`, one
// `sprite bi-NAME <svg ...>` block per icon). That file is not bundled. This script packs it into
// apps/web/src/render/stdlib/bootstrap/: an index (name -> bucket) and one JSON file per alphabetic bucket, so the
// app loads only the buckets of the icons a diagram uses. The output is data: nothing downloaded is executed and
// nothing is fetched at runtime. The sprite text regenerated from a bucket entry (render/bootstrap-icons.ts) is
// checked here against the upstream block for every icon before anything is written.
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const STDLIB = "plantuml/plantuml-stdlib";
const STDLIB_COMMIT = "6a9993f714ef61f4cd565726531d142151f86389";
const STDLIB_DIR = "bootstrap1.13.1";
const STDLIB_VERSION = "1.13.1";
const ICONS = "twbs/icons";
const ICONS_TAG = `v${STDLIB_VERSION}`;
// Must match bootstrapBucket() in apps/web/src/render/bootstrap-icons.ts.
const BUCKETS = ["0a", "b", "c", "de", "f", "gh", "ik", "l", "mo", "p", "qr", "s", "tu", "vz"];
const PREFIX = "bi-";
// Icons with a path longer than this are marked "!" in the index (see bootstrapTooDetailed in render/bootstrap-icons.ts,
// which reads the same file). The engine cannot draw them in a worker; the picker and completion leave them out.
const MAX_PATH_CHARS = JSON.parse(
  await readFile(new URL("../apps/web/src/render/bootstrap-limit.json", import.meta.url), "utf8"),
).maxPathChars;
const HEADER = '<svg width="16" height="16">';

function bucketOf(name) {
  const first = name.charAt(0);
  if (first >= "0" && first <= "9") return "0a";
  for (const group of BUCKETS) {
    if (group.length === 1 ? first === group : first >= group.charAt(0) && first <= group.charAt(1)) return group;
  }
  return "0a";
}

// One element line is a plain `<path d="..."/>` (stored as its d), an evenodd path (d with a leading "!"), or any
// other element, stored as its whole trimmed text (it starts with "<").
function packElement(line) {
  const trimmed = line.trim();
  const plain = /^<path d="([^"]*)"\/>$/.exec(trimmed);
  if (plain) return plain[1];
  const evenodd = /^<path fill-rule="evenodd" d="([^"]*)"\/>$/.exec(trimmed);
  if (evenodd) return `!${evenodd[1]}`;
  return trimmed;
}

function unpackElement(element) {
  if (element.startsWith("<")) return `  ${element}`;
  if (element.startsWith("!")) return `  <path fill-rule="evenodd" d="${element.slice(1)}"/>`;
  return `  <path d="${element}"/>`;
}

function rebuild(name, entry) {
  const elements = typeof entry === "string" ? [entry] : entry;
  return `sprite ${PREFIX}${name} ${HEADER}\n${elements.map(unpackElement).join("\n")}\n</svg>\n`;
}

async function fetchText(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return (await response.text()).replace(/\r\n/g, "\n");
    } catch (error) {
      if (attempt >= 4) throw new Error(`${url}: ${error.message}`, { cause: error });
    }
  }
}

const source = await fetchText(
  `https://raw.githubusercontent.com/${STDLIB}/${STDLIB_COMMIT}/stdlib/${STDLIB_DIR}/bootstrap.puml`,
);
const lines = source.split("\n");
if (lines[0] !== "@startuml" || lines[1] !== "" || lines.at(-2) !== "@enduml" || lines.at(-1) !== "")
  throw new Error("Unexpected start or end of bootstrap.puml");

// A linear parse: `sprite bi-NAME <svg ...>`, element lines up to `</svg>`, then one blank line.
const icons = [];
let index = 2;
const body = lines.length - 2;
while (index < body) {
  const line = lines[index];
  if (!line.startsWith(`sprite ${PREFIX}`) || !line.endsWith(` ${HEADER}`))
    throw new Error(`Line ${index + 1}: not a sprite header: ${line.slice(0, 80)}`);
  const name = line.slice(`sprite ${PREFIX}`.length, line.length - HEADER.length - 1);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) throw new Error(`Line ${index + 1}: unexpected icon name ${name}`);
  const start = index;
  index++;
  const elements = [];
  while (index < body && lines[index] !== "</svg>") elements.push(packElement(lines[index++]));
  if (lines[index] !== "</svg>" || lines[index + 1] !== "" || elements.length === 0)
    throw new Error(`${name}: malformed sprite block`);
  index += 2;
  const text = lines.slice(start, index - 1).join("\n") + "\n";
  icons.push({
    name,
    text,
    entry:
      elements.length === 1 && !elements[0].startsWith("!") && !elements[0].startsWith("<") ? elements[0] : elements,
  });
}
if (index !== body) throw new Error("Trailing text after the last sprite");
icons.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
for (let i = 1; i < icons.length; i++)
  if (icons[i].name === icons[i - 1].name) throw new Error(`Duplicate icon ${icons[i].name}`);
for (const { name, text, entry } of icons)
  if (rebuild(name, entry) !== text) throw new Error(`${name}: regenerated text differs from upstream`);

const target = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "apps",
  "web",
  "src",
  "render",
  "stdlib",
  "bootstrap",
);
await rm(target, { recursive: true, force: true });
await mkdir(target, { recursive: true });

const buckets = new Map(BUCKETS.map((id) => [id, {}]));
const indexJson = {};
let exceptions = 0;
let tooDetailed = 0;
for (const { name, entry } of icons) {
  if (typeof entry !== "string") exceptions++;
  const bucket = bucketOf(name);
  buckets.get(bucket)[name] = entry;
  const detailed = (Array.isArray(entry) ? entry : [entry]).some(
    (element) =>
      !element.startsWith("<") && (element.startsWith("!") ? element.length - 1 : element.length) > MAX_PATH_CHARS,
  );
  if (detailed) tooDetailed++;
  indexJson[name] = detailed ? `${bucket}!` : bucket;
}
const lineFile = (object) =>
  "{\n" +
  Object.entries(object)
    .map(([key, value]) => `${JSON.stringify(key)}:${JSON.stringify(value)}`)
    .join(",\n") +
  "\n}\n";
await writeFile(join(target, "index.json"), lineFile(indexJson));
const bucketSizes = {};
let totalBytes = 0;
for (const [id, content] of buckets) {
  if (Object.keys(content).length === 0) continue;
  const text = lineFile(content);
  await writeFile(join(target, `bucket-${id}.json`), text);
  bucketSizes[id] = Object.keys(content).length;
  totalBytes += text.length;
}

const licence = await fetchText(`https://raw.githubusercontent.com/${ICONS}/${ICONS_TAG}/LICENSE`);
await writeFile(join(target, "LICENSE"), licence);
const date = new Date().toISOString().slice(0, 10);
await writeFile(
  join(target, "manifest.json"),
  JSON.stringify(
    {
      stdlib: STDLIB,
      stdlibCommit: STDLIB_COMMIT,
      stdlibFile: `stdlib/${STDLIB_DIR}/bootstrap.puml`,
      upstream: ICONS,
      version: STDLIB_VERSION,
      licenceTag: ICONS_TAG,
      licenceSummary: "MIT",
      date,
      bucketRule: BUCKETS,
      icons: icons.length,
      exceptions,
      maxPathChars: MAX_PATH_CHARS,
      tooDetailed,
      buckets: bucketSizes,
    },
    null,
    2,
  ) + "\n",
);
await writeFile(
  join(target, "README.md"),
  `# Bootstrap Icons (bundled)

- Source: https://github.com/${STDLIB}, \`stdlib/${STDLIB_DIR}/bootstrap.puml\` at commit ${STDLIB_COMMIT}
- Icons: https://github.com/${ICONS} (Bootstrap Icons ${STDLIB_VERSION}), MIT, Copyright (c) 2019-2024 The Bootstrap Authors (see LICENSE)
- Packed on: ${date}
- ${icons.length} icons, used in PlantUML as \`<$bi-NAME>\` after \`!include <bootstrap/bootstrap>\` (or \`<bootstrap${STDLIB_VERSION}/bootstrap>\`)

These files are data, packed by \`node scripts/update-bootstrap-stdlib.mjs\`. Nothing here is fetched at runtime.

- Upstream is one 1 MB include file with one \`sprite bi-NAME <svg ...>\` block per icon. Here \`index.json\` maps each
  icon name (without the \`bi-\` prefix) to its bucket, and \`bucket-<id>.json\` holds the icons of that bucket. The
  bucket is the icon name's first character: digits and \`a\` go to \`0a\`, then \`b\`, \`c\`, \`de\`, \`f\`, \`gh\`,
  \`ik\`, \`l\`, \`mo\`, \`p\`, \`qr\`, \`s\`, \`tu\`, \`vz\`.
- An icon is the \`d\` attribute of its single \`<path>\`, or a list of elements: a plain path is its \`d\`, a path with
  \`fill-rule="evenodd"\` is its \`d\` after a \`!\`, and any other element is its whole text. \`render/bootstrap-icons.ts\`
  regenerates the exact upstream sprite block, and the script checks that for every icon before writing.
- \`!include <bootstrap/bootstrap>\` expands to the blocks of the icons the diagram uses, not the whole file.
- \`manifest.json\` records the commit, date, counts and bucket sizes.

Refresh with \`node scripts/update-bootstrap-stdlib.mjs\`. Do not edit these files by hand.
`,
);
console.log(`${icons.length} icons, ${Object.keys(bucketSizes).length} buckets, ${exceptions} exceptions`);
console.log(`Total ${totalBytes} bytes of buckets from ${STDLIB}@${STDLIB_COMMIT}`);
