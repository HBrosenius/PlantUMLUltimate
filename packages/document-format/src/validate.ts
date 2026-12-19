import {
  DOCUMENT_LIMITS,
  DocumentFormatError,
  type ContentRecord,
  type PortableDiagramKind,
  type PortableDocument,
  type PortableDeliveryScenario,
  type PortableProject,
  type PortableProjectElement,
  type PortableProjectElementKind,
  type PortableProjectLink,
  type PortableProjectLinkKind,
  type PortableVersion,
  type PortableVersionReason,
} from "./types";

const UTF8 = new TextEncoder();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256 = /^[0-9a-f]{64}$/;
const DIAGRAM_KINDS = new Set<PortableDiagramKind>([
  "gantt",
  "sequence",
  "usecase",
  "class",
  "component",
  "activity",
  "wbs",
  "mindmap",
  "c4",
  "state",
  "plantuml",
]);
const VERSION_REASONS = new Set<PortableVersionReason>([
  "opened",
  "saved",
  "manual",
  "before-restore",
  "restored",
  "collaboration",
]);
const PROJECT_ELEMENT_KINDS = new Set<PortableProjectElementKind>([
  "sequence-participant",
  "class-entity",
  "gantt-task",
  "wbs-node",
]);
const PROJECT_LINK_KINDS = new Set<PortableProjectLinkKind>(["represents", "implements", "relates"]);

export function validateDeliveryScenarios(value: unknown): asserts value is PortableDeliveryScenario[] {
  if (!Array.isArray(value)) invalid("deliveryScenarios must be an array");
  if (value.length > 20) limit("Keep at most 20 saved scenarios per diagram");
  if (UTF8.encode(JSON.stringify(value)).byteLength > 2_000_000) limit("Saved scenarios exceed the 2 MB limit");
  const ids = new Set<string>();
  for (const entry of value) {
    const item = record(entry, "saved scenario");
    exactKeys(item, ["id", "name", "assumptions", "baseSource", "source", "capacities", "updatedAt"], "saved scenario");
    const id = string(item.id, "scenario.id", DOCUMENT_LIMITS.maxIdentifierCharacters);
    if (!id || ids.has(id)) invalid("Invalid or duplicate saved scenario ID");
    ids.add(id);
    if (!string(item.name, "scenario.name", 100).trim()) invalid("Scenario name cannot be empty");
    string(item.assumptions, "scenario.assumptions", 2000);
    timestamp(item.updatedAt, "scenario.updatedAt");
    for (const key of ["baseSource", "source"] as const) {
      const source = string(item[key], `scenario.${key}`, 500_000);
      if (source.split("\n").length > 5000) limit("Scenario source exceeds 5,000 lines");
      if (!/^\s*@startgantt\b/m.test(source) || !/^\s*@endgantt\b/m.test(source))
        invalid("A scenario must contain a complete Gantt diagram");
    }
    const capacities = record(item.capacities, "scenario.capacities");
    for (const [name, capacity] of Object.entries(capacities)) {
      if (!name || name === "__proto__" || typeof capacity !== "number" || !Number.isFinite(capacity) || capacity < 0)
        invalid("Invalid scenario resource capacity");
    }
  }
}

function invalid(message: string): never {
  throw new DocumentFormatError("invalid-file", message);
}

function limit(message: string): never {
  throw new DocumentFormatError("limit-exceeded", message);
}

function record(value: unknown, name: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid(`${name} must be an object`);
  return value as Record<string, unknown>;
}

function exactKeys(value: Record<string, unknown>, allowed: readonly string[], name: string): void {
  const extras = Object.keys(value).filter((key) => !allowed.includes(key));
  if (extras.length) invalid(`${name} contains unsupported field ${extras[0]}`);
}

function string(value: unknown, name: string, maxCharacters?: number): string {
  if (typeof value !== "string") invalid(`${name} must be a string`);
  if (maxCharacters !== undefined && value.length > maxCharacters) limit(`${name} is too long`);
  return value;
}

function integer(value: unknown, name: string, minimum: number, maximum: number): number {
  if (!Number.isSafeInteger(value) || (value as number) < minimum || (value as number) > maximum)
    invalid(`${name} must be a whole number from ${minimum} to ${maximum}`);
  return value as number;
}

function identifier(value: unknown, name: string): string {
  const result = string(value, name, DOCUMENT_LIMITS.maxIdentifierCharacters);
  if (!result || !UUID.test(result)) invalid(`${name} must be a UUID`);
  return result;
}

function hash(value: unknown, name: string): string {
  const result = string(value, name, 64);
  if (!SHA256.test(result)) invalid(`${name} must be a lowercase SHA-256 hash`);
  return result;
}

function timestamp(value: unknown, name: string): string {
  const result = string(value, name, 32);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(result) || !Number.isFinite(Date.parse(result)))
    invalid(`${name} must be a UTC ISO timestamp`);
  return result;
}

function diagramKind(value: unknown, name: string): PortableDiagramKind {
  if (typeof value !== "string" || !DIAGRAM_KINDS.has(value as PortableDiagramKind))
    invalid(`${name} is not a supported diagram kind`);
  return value as PortableDiagramKind;
}

function base64(value: unknown, name: string): string {
  const result = string(value, name);
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(result))
    invalid(`${name} must be canonical base64`);
  return result;
}

function validateContent(value: unknown, index: number, preceding: Set<string>): ContentRecord {
  const item = record(value, `contents[${index}]`);
  const id = hash(item.id, `contents[${index}].id`);
  if (preceding.has(id)) invalid(`contents contains duplicate ID ${id}`);
  const byteLength = integer(item.byteLength, `contents[${index}].byteLength`, 0, DOCUMENT_LIMITS.maxSourceBytes);
  if (item.kind === "full") {
    exactKeys(item, ["id", "kind", "source", "byteLength"], `contents[${index}]`);
    const source = string(item.source, `contents[${index}].source`);
    if (UTF8.encode(source).byteLength !== byteLength) invalid(`contents[${index}].byteLength does not match source`);
  } else if (item.kind === "splice") {
    exactKeys(
      item,
      ["id", "kind", "baseContentId", "prefixBytes", "deleteBytes", "insertBase64", "byteLength"],
      `contents[${index}]`,
    );
    const baseContentId = hash(item.baseContentId, `contents[${index}].baseContentId`);
    if (!preceding.has(baseContentId)) invalid(`contents[${index}] must reference an earlier base content`);
    integer(item.prefixBytes, `contents[${index}].prefixBytes`, 0, DOCUMENT_LIMITS.maxSourceBytes);
    integer(item.deleteBytes, `contents[${index}].deleteBytes`, 0, DOCUMENT_LIMITS.maxSourceBytes);
    base64(item.insertBase64, `contents[${index}].insertBase64`);
  } else invalid(`contents[${index}].kind is not supported`);
  preceding.add(id);
  return item as unknown as ContentRecord;
}

function validateVersion(value: unknown, index: number, preceding: Set<string>): PortableVersion {
  const item = record(value, `versions[${index}]`);
  exactKeys(
    item,
    [
      "id",
      "parentVersionId",
      "contentId",
      "createdAt",
      "sequence",
      "reason",
      "label",
      "author",
      "pinned",
      "diagramKind",
      "ancestryTruncated",
    ],
    `versions[${index}]`,
  );
  const id = identifier(item.id, `versions[${index}].id`);
  if (preceding.has(id)) invalid(`versions contains duplicate ID ${id}`);
  if (item.parentVersionId !== undefined) {
    const parent = identifier(item.parentVersionId, `versions[${index}].parentVersionId`);
    if (!preceding.has(parent)) invalid(`versions[${index}] must reference an earlier parent version`);
  }
  hash(item.contentId, `versions[${index}].contentId`);
  timestamp(item.createdAt, `versions[${index}].createdAt`);
  integer(item.sequence, `versions[${index}].sequence`, 0, Number.MAX_SAFE_INTEGER);
  if (typeof item.reason !== "string" || !VERSION_REASONS.has(item.reason as PortableVersionReason))
    invalid(`versions[${index}].reason is not supported`);
  if (item.label !== undefined) string(item.label, `versions[${index}].label`, DOCUMENT_LIMITS.maxLabelCharacters);
  if (typeof item.pinned !== "boolean") invalid(`versions[${index}].pinned must be boolean`);
  diagramKind(item.diagramKind, `versions[${index}].diagramKind`);
  if (item.ancestryTruncated !== undefined && item.ancestryTruncated !== true)
    invalid(`versions[${index}].ancestryTruncated must be true when present`);
  if (item.author !== undefined) {
    const author = record(item.author, `versions[${index}].author`);
    exactKeys(author, ["id", "name", "color"], `versions[${index}].author`);
    string(author.id, `versions[${index}].author.id`, DOCUMENT_LIMITS.maxIdentifierCharacters);
    string(author.name, `versions[${index}].author.name`, DOCUMENT_LIMITS.maxAuthorNameCharacters);
    string(author.color, `versions[${index}].author.color`, DOCUMENT_LIMITS.maxIdentifierCharacters);
  }
  preceding.add(id);
  return item as unknown as PortableVersion;
}

export function validateDocument(value: unknown): PortableDocument {
  const document = record(value, "document");
  exactKeys(
    document,
    ["schemaVersion", "documentId", "savedAt", "current", "settings", "historyPolicy", "versions", "contents"],
    "document",
  );
  if (document.schemaVersion !== 1) {
    if (Number.isSafeInteger(document.schemaVersion))
      throw new DocumentFormatError(
        "unsupported-version",
        `Unsupported document schema version ${document.schemaVersion}`,
      );
    invalid("schemaVersion must be 1");
  }
  identifier(document.documentId, "documentId");
  timestamp(document.savedAt, "savedAt");

  const current = record(document.current, "current");
  exactKeys(current, ["source", "sourceHash", "diagramKind", "baselineVersionId"], "current");
  const currentSource = string(current.source, "current.source");
  if (UTF8.encode(currentSource).byteLength > DOCUMENT_LIMITS.maxSourceBytes) limit("current.source exceeds 5 MiB");
  hash(current.sourceHash, "current.sourceHash");
  diagramKind(current.diagramKind, "current.diagramKind");
  const baselineVersionId =
    current.baselineVersionId === undefined
      ? undefined
      : identifier(current.baselineVersionId, "current.baselineVersionId");

  const settings = record(document.settings, "settings");
  exactKeys(settings, ["resourceCapacities", "progressForecast", "reportingHistory", "deliveryScenarios"], "settings");
  if (settings.deliveryScenarios !== undefined) validateDeliveryScenarios(settings.deliveryScenarios);
  if (settings.reportingHistory !== undefined) {
    if (!Array.isArray(settings.reportingHistory)) invalid("reportingHistory must be an array");
    if (settings.reportingHistory.length > 100) limit("Reporting history is limited to 100 pinned observations");
    const observationIds = new Set<string>();
    let reportingBytes = 0;
    for (const value of settings.reportingHistory) {
      const observation = record(value, "reporting observation");
      exactKeys(
        observation,
        ["version", "id", "capturedAt", "effectiveDate", "timeZone", "sourceHash", "source", "provenance"],
        "reporting observation",
      );
      if (observation.version !== 1 || observation.provenance !== "explicit")
        invalid("Unsupported reporting observation version or provenance");
      const id = identifier(observation.id, "reporting observation id");
      if (observationIds.has(id)) invalid("Duplicate reporting observation id");
      observationIds.add(id);
      const captured = string(observation.capturedAt, "capturedAt", 40);
      if (!Number.isFinite(Date.parse(captured)) || new Date(captured).toISOString() !== captured)
        invalid("Invalid reporting capture timestamp");
      const effective = string(observation.effectiveDate, "effectiveDate", 10);
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(effective) ||
        !Number.isFinite(Date.parse(effective)) ||
        new Date(effective).toISOString().slice(0, 10) !== effective
      )
        invalid("Invalid reporting effective date");
      const zone = string(observation.timeZone, "timeZone", 100);
      try {
        new Intl.DateTimeFormat("en", { timeZone: zone });
      } catch {
        invalid("Invalid reporting time zone");
      }
      const hash = string(observation.sourceHash, "sourceHash", 64);
      if (!SHA256.test(hash)) invalid("Invalid reporting source fingerprint");
      const source = string(observation.source, "reporting source");
      reportingBytes += UTF8.encode(source).byteLength;
      if (UTF8.encode(source).byteLength > DOCUMENT_LIMITS.maxSourceBytes || reportingBytes > 16 * 1024 * 1024)
        limit("Reporting observations exceed 16 MiB retention budget");
    }
  }
  const capacities = record(settings.resourceCapacities, "settings.resourceCapacities");
  for (const [name, capacity] of Object.entries(capacities)) {
    if (!name || name.length > DOCUMENT_LIMITS.maxAuthorNameCharacters) limit("Resource capacity name is too long");
    // Copying this key into a plain object would replace its prototype.
    if (name === "__proto__") invalid("settings.resourceCapacities has a reserved resource name");
    integer(capacity, `settings.resourceCapacities.${name}`, 1, 500);
  }
  if (settings.progressForecast !== undefined) {
    const progress = record(settings.progressForecast, "settings.progressForecast");
    exactKeys(progress, ["enabled", "remainingDays", "asOf", "timeZone"], "settings.progressForecast");
    if (typeof progress.enabled !== "boolean") invalid("settings.progressForecast.enabled must be a boolean");
    if (progress.asOf !== undefined) {
      const asOf = string(progress.asOf, "settings.progressForecast.asOf", 10);
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(asOf) ||
        Number.isNaN(Date.parse(`${asOf}T00:00:00Z`)) ||
        new Date(`${asOf}T00:00:00Z`).toISOString().slice(0, 10) !== asOf
      )
        invalid("settings.progressForecast.asOf must be a valid ISO date");
    }
    if (progress.timeZone !== undefined) {
      const timeZone = string(progress.timeZone, "settings.progressForecast.timeZone", 100);
      try {
        new Intl.DateTimeFormat("en-US", { timeZone }).format();
      } catch {
        invalid("settings.progressForecast.timeZone must be a valid IANA time zone");
      }
    }
    const remaining = record(progress.remainingDays, "settings.progressForecast.remainingDays");
    if (Object.keys(remaining).length > 5_000) limit("Too many remaining-work overrides");
    for (const [taskId, days] of Object.entries(remaining)) {
      string(taskId, "settings.progressForecast task ID", DOCUMENT_LIMITS.maxIdentifierCharacters);
      if (taskId === "__proto__") invalid("settings.progressForecast has a reserved task ID");
      integer(days, `settings.progressForecast.remainingDays.${taskId}`, 1, 10_000);
    }
  }

  const historyPolicy = record(document.historyPolicy, "historyPolicy");
  exactKeys(historyPolicy, ["maxVersions", "maxLogicalBytes"], "historyPolicy");
  integer(historyPolicy.maxVersions, "historyPolicy.maxVersions", 10, 500);
  integer(historyPolicy.maxLogicalBytes, "historyPolicy.maxLogicalBytes", 1024 * 1024, 64 * 1024 * 1024);

  if (!Array.isArray(document.contents)) invalid("contents must be an array");
  if (document.contents.length > DOCUMENT_LIMITS.maxContents) limit("contents exceeds 500 records");
  const contentIds = new Set<string>();
  const contents = document.contents.map((item, index) => validateContent(item, index, contentIds));

  if (!Array.isArray(document.versions)) invalid("versions must be an array");
  if (document.versions.length > DOCUMENT_LIMITS.maxVersions) limit("versions exceeds 500 records");
  const versionIds = new Set<string>();
  let previous: PortableVersion | undefined;
  const versions = document.versions.map((item, index) => {
    const version = validateVersion(item, index, versionIds);
    if (!contentIds.has(version.contentId)) invalid(`versions[${index}] references missing content`);
    if (
      previous &&
      (version.sequence < previous.sequence ||
        (version.sequence === previous.sequence && version.id.localeCompare(previous.id) < 0))
    )
      invalid("versions must be ordered by sequence and ID");
    previous = version;
    return version;
  });
  const expandedBytes = contents.reduce((total, item) => total + item.byteLength, 0);
  if (expandedBytes > DOCUMENT_LIMITS.maxExpandedHistoryBytes) limit("Expanded unique history exceeds 64 MiB");
  if (baselineVersionId && !versionIds.has(baselineVersionId))
    invalid("current baseline must reference a retained version");
  return { ...document, contents, versions } as unknown as PortableDocument;
}

function validateProjectElement(value: unknown, index: number): PortableProjectElement {
  const item = record(value, `elements[${index}]`);
  exactKeys(item, ["id", "documentId", "kind", "locator"], `elements[${index}]`);
  identifier(item.id, `elements[${index}].id`);
  identifier(item.documentId, `elements[${index}].documentId`);
  if (typeof item.kind !== "string" || !PROJECT_ELEMENT_KINDS.has(item.kind as PortableProjectElementKind))
    invalid(`elements[${index}].kind is not supported`);
  const locator = record(item.locator, `elements[${index}].locator`);
  exactKeys(
    locator,
    ["symbolKey", "keyType", "declarationHash", "sourceHash", "from", "to"],
    `elements[${index}].locator`,
  );
  if (!string(locator.symbolKey, `elements[${index}].locator.symbolKey`, DOCUMENT_LIMITS.maxProjectSymbolKeyCharacters))
    invalid(`elements[${index}].locator.symbolKey must not be empty`);
  if (locator.keyType !== "alias" && locator.keyType !== "semantic-key")
    invalid(`elements[${index}].locator.keyType is not supported`);
  hash(locator.declarationHash, `elements[${index}].locator.declarationHash`);
  hash(locator.sourceHash, `elements[${index}].locator.sourceHash`);
  const from = integer(locator.from, `elements[${index}].locator.from`, 0, Number.MAX_SAFE_INTEGER);
  const to = integer(locator.to, `elements[${index}].locator.to`, 1, Number.MAX_SAFE_INTEGER);
  if (to <= from) invalid(`elements[${index}].locator range is invalid`);
  return item as unknown as PortableProjectElement;
}

function validProjectLink(link: PortableProjectLink, elements: ReadonlyMap<string, PortableProjectElement>): boolean {
  const from = elements.get(link.from);
  const to = elements.get(link.to);
  if (!from || !to) return false;
  if (link.kind === "relates")
    return from.kind === "wbs-node" && to.kind === "wbs-node" && from.documentId !== to.documentId;
  if (link.kind === "represents") return from.kind === "sequence-participant" && to.kind === "class-entity";
  return (
    from.kind === "gantt-task" &&
    (to.kind === "gantt-task" || to.kind === "sequence-participant" || to.kind === "class-entity")
  );
}

export function validateProject(value: unknown): PortableProject {
  const project = record(value, "project");
  exactKeys(
    project,
    ["schemaVersion", "projectId", "revisionId", "name", "savedAt", "diagrams", "elements", "links"],
    "project",
  );
  if (project.schemaVersion !== 2) {
    if (Number.isSafeInteger(project.schemaVersion))
      throw new DocumentFormatError(
        "unsupported-version",
        `Unsupported project schema version ${project.schemaVersion}`,
      );
    invalid("project.schemaVersion must be 2");
  }
  identifier(project.projectId, "project.projectId");
  identifier(project.revisionId, "project.revisionId");
  if (!string(project.name, "project.name", DOCUMENT_LIMITS.maxProjectNameCharacters).trim())
    invalid("project.name must not be empty");
  timestamp(project.savedAt, "project.savedAt");
  if (!Array.isArray(project.diagrams)) invalid("project.diagrams must be an array");
  if (project.diagrams.length > DOCUMENT_LIMITS.maxProjectDiagrams) limit("project contains too many diagrams");
  const diagramIds = new Set<string>();
  let expandedBytes = 0;
  const diagrams = project.diagrams.map((value, index) => {
    const item = record(value, `diagrams[${index}]`);
    exactKeys(item, ["id", "name", "document", "wbsGantt"], `diagrams[${index}]`);
    const id = identifier(item.id, `diagrams[${index}].id`);
    if (diagramIds.has(id)) invalid(`diagrams contains duplicate ID ${id}`);
    diagramIds.add(id);
    if (!string(item.name, `diagrams[${index}].name`, DOCUMENT_LIMITS.maxProjectNameCharacters).trim())
      invalid(`diagrams[${index}].name must not be empty`);
    const document = validateDocument(item.document);
    expandedBytes += UTF8.encode(document.current.source).byteLength;
    expandedBytes += UTF8.encode(JSON.stringify(document.settings.deliveryScenarios ?? [])).byteLength;
    expandedBytes += document.contents.reduce((total, content) => total + content.byteLength, 0);
    let wbsGantt: PortableProject["diagrams"][number]["wbsGantt"];
    if (item.wbsGantt !== undefined) {
      const link = record(item.wbsGantt, `diagrams[${index}].wbsGantt`);
      exactKeys(link, ["wbsDiagramId", "links", "dependencies"], `diagrams[${index}].wbsGantt`);
      const wbsDiagramId = identifier(link.wbsDiagramId, `diagrams[${index}].wbsGantt.wbsDiagramId`);
      if (!Array.isArray(link.links) || !Array.isArray(link.dependencies))
        invalid(`diagrams[${index}].wbsGantt has invalid lists`);
      if (
        link.links.length > DOCUMENT_LIMITS.maxProjectElements ||
        link.dependencies.length > DOCUMENT_LIMITS.maxProjectLinks
      )
        limit(`diagrams[${index}].wbsGantt contains too many links`);
      const links = link.links.map((value, linkIndex) => {
        const entry = record(value, `diagrams[${index}].wbsGantt.links[${linkIndex}]`);
        exactKeys(entry, ["wbsAlias", "ganttAlias"], `diagrams[${index}].wbsGantt.links[${linkIndex}]`);
        return {
          wbsAlias: string(entry.wbsAlias, "wbsAlias", 256),
          ganttAlias: string(entry.ganttAlias, "ganttAlias", 256),
        };
      });
      const dependencies = link.dependencies.map((value, linkIndex) => {
        const entry = record(value, `diagrams[${index}].wbsGantt.dependencies[${linkIndex}]`);
        exactKeys(entry, ["from", "to"], `diagrams[${index}].wbsGantt.dependencies[${linkIndex}]`);
        return { from: string(entry.from, "from", 256), to: string(entry.to, "to", 256) };
      });
      wbsGantt = { wbsDiagramId, links, dependencies };
    }
    return { id, name: item.name, document, ...(wbsGantt ? { wbsGantt } : {}) };
  });
  for (const [index, diagram] of diagrams.entries()) {
    if (
      diagram.wbsGantt &&
      !diagrams.some(
        (item) => item.id === diagram.wbsGantt!.wbsDiagramId && item.document.current.diagramKind === "wbs",
      )
    )
      invalid(`diagrams[${index}].wbsGantt references an unknown WBS diagram`);
    if (diagram.wbsGantt && diagram.document.current.diagramKind === "mindmap")
      invalid(`diagrams[${index}].wbsGantt is not supported on a mindmap diagram`);
  }
  if (expandedBytes > DOCUMENT_LIMITS.maxProjectExpandedBytes) limit("project history exceeds aggregate limit");
  if (!Array.isArray(project.elements)) invalid("project.elements must be an array");
  if (project.elements.length > DOCUMENT_LIMITS.maxProjectElements) limit("project contains too many elements");
  const elementIds = new Set<string>();
  const elements = project.elements.map((value, index) => {
    const element = validateProjectElement(value, index);
    if (elementIds.has(element.id)) invalid(`elements contains duplicate ID ${element.id}`);
    if (!diagramIds.has(element.documentId)) invalid(`elements[${index}] references an unknown diagram`);
    elementIds.add(element.id);
    return element;
  });
  if (!Array.isArray(project.links)) invalid("project.links must be an array");
  if (project.links.length > DOCUMENT_LIMITS.maxProjectLinks) limit("project contains too many links");
  const elementById = new Map(elements.map((element) => [element.id, element]));
  const linkIds = new Set<string>();
  const links = project.links.map((value, index) => {
    const item = record(value, `links[${index}]`);
    exactKeys(item, ["id", "kind", "from", "to"], `links[${index}]`);
    const id = identifier(item.id, `links[${index}].id`);
    if (linkIds.has(id)) invalid(`links contains duplicate ID ${id}`);
    if (typeof item.kind !== "string" || !PROJECT_LINK_KINDS.has(item.kind as PortableProjectLinkKind))
      invalid(`links[${index}].kind is not supported`);
    const link = {
      id,
      kind: item.kind as PortableProjectLinkKind,
      from: identifier(item.from, `links[${index}].from`),
      to: identifier(item.to, `links[${index}].to`),
    };
    if (!validProjectLink(link, elementById)) invalid(`links[${index}] has incompatible endpoints`);
    linkIds.add(id);
    return link;
  });
  return { ...project, diagrams, elements, links } as unknown as PortableProject;
}
