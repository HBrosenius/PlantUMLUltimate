import { DIAGRAM_KIND_ORDER } from "@plantuml-studio/document-format/diagram-kinds";
import type { DiagramKind } from "./diagram-kind";

/**
 * What the app does for each diagram kind, in one place. Lists of kinds ("which kinds have semantic review",
 * "which kinds the AI assistant can change") and the messages that name them are derived from this table, so
 * adding a kind or a capability is one edit here instead of a search for hand-written lists.
 */
export interface DiagramCapabilities {
  /** The name used in messages, as written in a sentence ("Use Case"). */
  label: string;
  /** `buildReviewGroups` names the changes for this kind (Version history, project review, AI proposals, the CLI). */
  semanticReview: boolean;
  /** "Ask AI to change the selection…" works for this kind. */
  aiEdit: boolean;
  /** The source editor offers Rename symbol and Find references. */
  symbolRename: boolean;
  /** Source is a list of tasks or nodes with dates or links: the phone work list and the Plan commands apply. */
  workList: boolean;
  /** Parsed and edited as classes, members and relationships (Class and Component share one model). */
  classModel: boolean;
  /** Source is a tree of depth-marker lines (WBS and Mindmap). */
  treeMarkers: boolean;
  /** "Save as personal starter" accepts this kind. */
  personalStarter: boolean;
  /**
   * The editor runs this kind's own syntax diagnostics and quick fixes. Off for the generic PlantUML kind, where
   * only the rendering engine's errors are shown (the checks would guess at syntax they do not know).
   */
  kindDiagnostics: boolean;
  /** "Format source" can normalise this kind's source (everything but Activity today). */
  formatSource: boolean;
}

export type DiagramCapability = Exclude<keyof DiagramCapabilities, "label">;

/** The `@start…` / `@end…` suffix PlantUML uses for a kind. */
export type DiagramTagSuffix = "gantt" | "wbs" | "kanban" | "mindmap" | "uml";

/**
 * Everything pure that is known about one kind. UI behaviour (previews, dialogs, menus) does not belong here: this
 * module is imported on the first screen and by the CLI, so it holds data only.
 *
 * Kept as plain object literals and functions, with no top-level `Set` or `Map`: lazily loaded modules must stay
 * tree-shakeable (6 December learning). A new `DiagramKind` fails to compile until it has a row.
 */
export interface KindMeta {
  /** Capabilities, including the sentence-case `label` ("Use Case"). */
  capabilities: DiagramCapabilities;
  /** The name the review CLI prints. Differs from `capabilities.label` only for Use case. */
  cliLabel: string;
  /** The name in "Add to X diagram" and similar. Differs from `capabilities.label` only for Use case. */
  noun: string;
  /** The suffix of `@startX` / `@endX`. Every PlantUML kind not listed here is `uml`. */
  tagSuffix: DiagramTagSuffix;
  /** Short per-kind text. Long text (AI prompt rules, starter sources) stays in lazy modules, not in this eager table. */
  text: KindText;
}

export interface KindText {
  /** Statement keywords the misspelling repair knows for this kind, on top of the ones every kind shares. */
  keywords: readonly string[];
  /** The small source the theme gallery renders to show a theme. */
  themePreview: string;
  /** One valid declaration, quoted in the manual error guidance ("for example: ..."). Empty when there is none. */
  errorExample: string;
}

/** A capabilities row where every capability defaults to what most kinds do (review and symbol rename on). */
function row(label: string, overrides: Partial<Omit<DiagramCapabilities, "label">> = {}): DiagramCapabilities {
  return {
    label,
    semanticReview: true,
    aiEdit: false,
    symbolRename: true,
    workList: false,
    classModel: false,
    treeMarkers: false,
    personalStarter: false,
    kindDiagnostics: true,
    formatSource: true,
    ...overrides,
  };
}

/** One entry; the display name is the capability label unless a table below always spelled it differently. */
function meta(
  capabilities: DiagramCapabilities,
  text: KindText,
  tagSuffix: DiagramTagSuffix = "uml",
  names: { cliLabel?: string; noun?: string } = {},
): KindMeta {
  return {
    capabilities,
    cliLabel: names.cliLabel ?? capabilities.label,
    noun: names.noun ?? capabilities.label,
    tagSuffix,
    text,
  };
}

const lines = (...parts: string[]): string => parts.join("\n");

/** In display order. */
export const KIND_META: Readonly<Record<DiagramKind, KindMeta>> = {
  sequence: meta(row("Sequence", { aiEdit: true, personalStarter: true }), {
    // Sequence also exposes keyword diagnostics through its standalone language API.
    keywords: [],
    themePreview: lines(
      "@startuml",
      "actor User",
      "participant App",
      "User -> App: Request",
      "App --> User: Response",
      "@enduml",
    ),
    errorExample: 'participant "Order details" as Order',
  }),
  gantt: meta(
    row("Gantt", { aiEdit: true, workList: true, personalStarter: true }),
    {
      keywords: ["project", "printscale", "ganttscale", "projectscale", "language"],
      themePreview: lines(
        "@startgantt",
        "Project starts 2026-09-01",
        "[Plan] lasts 3 days",
        "[Build] starts at [Plan]'s end",
        "[Build] lasts 4 days",
        "@endgantt",
      ),
      errorExample: "[Order details] lasts 3 days",
    },
    "gantt",
  ),
  c4: meta(row("C4", { aiEdit: true, personalStarter: true }), {
    keywords: [],
    // Plain boxes: a theme preview should not load the whole C4 library.
    themePreview: lines(
      "@startuml",
      'rectangle "Customer" as User',
      'rectangle "Web app" as Web',
      'database "Database" as Db',
      "User --> Web : Uses",
      "Web --> Db : Reads and writes",
      "@enduml",
    ),
    errorExample: 'Container(order, "Order service", "Java")',
  }),
  state: meta(row("State", { aiEdit: true, personalStarter: true }), {
    keywords: [],
    themePreview: lines("@startuml", "[*] --> Idle", "Idle --> Working : start", "Working --> [*] : done", "@enduml"),
    errorExample: 'state "Order details" as Order',
  }),
  mindmap: meta(
    row("Mindmap", { aiEdit: true, treeMarkers: true, personalStarter: true }),
    {
      keywords: [],
      themePreview: lines("@startmindmap", "* Project", "** Discovery", "-- Delivery", "@endmindmap"),
      errorExample: "* Order details",
    },
    "mindmap",
  ),
  wbs: meta(
    row("WBS", { aiEdit: true, workList: true, treeMarkers: true, personalStarter: true }),
    {
      keywords: [],
      themePreview: lines("@startwbs", "* Project", "** Discovery", "** Delivery", "@endwbs"),
      errorExample: "* Order details",
    },
    "wbs",
  ),
  // Written with WBS lines between `@startkanban` and `@endkanban`. Change review has board words (`kanban-review.ts`).
  kanban: meta(
    row("Kanban", { aiEdit: true, symbolRename: false, treeMarkers: true, personalStarter: true }),
    {
      keywords: [],
      themePreview: lines("@startkanban", "* Board", "** To do", "*** Plan", "** Done", "@endkanban"),
      errorExample: "*** Order details",
    },
    "kanban",
  ),
  class: meta(row("Class", { aiEdit: true, classModel: true, personalStarter: true }), {
    keywords: ["class", "interface", "enum", "annotation", "abstract", "package", "namespace"],
    themePreview: lines(
      "@startuml",
      "class Order {",
      "  +total(): Money",
      "}",
      "class Item",
      "Order *-- Item",
      "@enduml",
    ),
    errorExample: 'class "Order details" as Order',
  }),
  usecase: meta(
    row("Use Case", { aiEdit: true, personalStarter: true }),
    {
      keywords: ["actor", "usecase", "rectangle", "package"],
      themePreview: lines("@startuml", "actor User", "(Sign in) as Login", "User --> Login", "@enduml"),
      errorExample: 'usecase "Order details" as Order',
    },
    "uml",
    { cliLabel: "Use case", noun: "Use case" },
  ),
  activity: meta(row("Activity", { aiEdit: true, personalStarter: true, formatSource: false }), {
    keywords: [
      "start",
      "stop",
      "end",
      "if",
      "else",
      "elseif",
      "endif",
      "while",
      "endwhile",
      "repeat",
      "switch",
      "case",
      "endswitch",
      "fork",
      "split",
      "partition",
      "detach",
      "kill",
      "backward",
      "label",
      "goto",
    ],
    themePreview: lines(
      "@startuml",
      "start",
      ":Plan;",
      "if (Approved?) then (yes)",
      "  :Build;",
      "endif",
      "stop",
      "@enduml",
    ),
    errorExample: ":Order details;",
  }),
  component: meta(row("Component", { aiEdit: true, classModel: true, personalStarter: true }), {
    keywords: [
      "component",
      "interface",
      "package",
      "node",
      "database",
      "cloud",
      "folder",
      "frame",
      "rectangle",
      "artifact",
      "storage",
      "queue",
    ],
    themePreview: lines(
      "@startuml",
      'component "Web application" as Web',
      'component "Order service" as Orders',
      'database "Orders" as Database',
      "Web --> Orders",
      "Orders --> Database",
      "@enduml",
    ),
    errorExample: 'component "Order details" as Order',
  }),
  // Any other PlantUML document (Timing, Object, Deployment, ER, JSON, YAML, Salt...): source editing, rendering,
  // engine diagnostics, export, history and line-level review only. A full member with explicit "none" slots.
  plantuml: meta(
    row("PlantUML", {
      semanticReview: false,
      symbolRename: false,
      kindDiagnostics: false,
      formatSource: false,
    }),
    {
      keywords: [],
      themePreview: lines("@startuml", 'robust "Web" as W', "@0", "W is Idle", "@100", "W is Busy", "@enduml"),
      errorExample: "",
    },
  ),
};

/** Every kind, in the table's display order (the list lives in document-format; re-exported for existing imports). */
export { DIAGRAM_KIND_ORDER };

/** The registry row. Throws for a string that is not a kind (a value that escaped the type system). */
export function kindMeta(kind: DiagramKind): KindMeta {
  const found = KIND_META[kind] as KindMeta | undefined;
  if (!found) throw new Error(`Unknown diagram kind: ${String(kind)}`);
  return found;
}
export const kindNoun = (kind: DiagramKind): string => kindMeta(kind).noun;
export const kindCliLabel = (kind: DiagramKind): string => kindMeta(kind).cliLabel;
export const kindTagSuffix = (kind: DiagramKind): DiagramTagSuffix => kindMeta(kind).tagSuffix;
/** `["@startuml", "@enduml"]`, `["@startgantt", "@endgantt"]`... */
export const kindTagMarkers = (kind: DiagramKind): [start: string, end: string] => {
  const suffix = kindMeta(kind).tagSuffix;
  return [`@start${suffix}`, `@end${suffix}`];
};
export const kindText = (kind: DiagramKind): KindText => kindMeta(kind).text;
