/** The declaration keywords of the Class parser, shared by everything that has to recognise a declaration line. */

/** The kinds the Class editor offers. PlantUML draws all of them like `class`; `static` is written `static class`. */
export const CLASS_KINDS = [
  "class",
  "abstract",
  "interface",
  "enum",
  "annotation",
  "entity",
  "struct",
  "record",
  "exception",
  "protocol",
  "dataclass",
  "metaclass",
  "stereotype",
  "static",
] as const;

/** The further kinds of Component diagrams, which share the parser. */
export const DEPLOYMENT_KINDS = [
  "component",
  "database",
  "queue",
  "cloud",
  "node",
  "artifact",
  "file",
  "folder",
  "rectangle",
] as const;

/** Regex source matching the keyword that opens a declaration of any kind. */
export const CLASS_DECLARATION_WORDS = [
  "abstract\\s+class",
  "static\\s+class",
  ...[...CLASS_KINDS, ...DEPLOYMENT_KINDS].filter((kind) => kind !== "static"),
].join("|");

/** The words a kind is written with. */
export const classKindKeyword = (kind: string) => (kind === "abstract" || kind === "static" ? `${kind} class` : kind);
/** The name a kind is shown with. */
export const classKindLabel = (kind: string) => (kind === "static" ? "static class" : kind);
