import { createHash } from "node:crypto";
import { sanitizeDisplayText } from "@plantuml-studio/review-core";
import { STDIN_NAME } from "./args";
import { compareStrings, type CheckResult, type Finding, type Severity } from "./model";

/** SARIF 2.1.0, the format GitHub code scanning and many editors read. Plan: docs/k6-cli-mcp-plan.md section 4. */
export const SARIF_SCHEMA = "https://json.schemastore.org/sarif-2.1.0.json";
export const SARIF_VERSION = "2.1.0";
const INFORMATION_URI = "https://github.com/HBrosenius/PlantUMLUltimate";
const FINGERPRINT_KEY = "plantumlStudioFinding/v1";

const LEVEL: Record<Severity, "error" | "warning" | "note"> = { error: "error", warning: "warning", note: "note" };

/** "unterminated-note" becomes "Unterminated note": a stable short description derived from the code itself. */
function describeCode(code: string): string {
  const words = code.replace(/[-_]+/g, " ").trim();
  return words === "" ? code : `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
}

/** A URI reference: forward slashes, no leading "./" or "/", each segment percent-encoded (spaces, "#", "%"). */
function artifactUri(file: string): string {
  const posix = file.replace(/\\/g, "/").replace(/^(?:\.\/)+/, "");
  return posix
    .split("/")
    .filter((segment) => segment !== "")
    .map(encodeURIComponent)
    .join("/");
}

/** Standard input under its default name has no file to point at; a name given with --stdin-name does. */
const hasLocation = (finding: Finding): boolean => finding.file !== STDIN_NAME;

function fingerprint(finding: Finding, occurrence: number): string {
  const text = `${finding.code}\n${artifactUri(finding.file)}\n${finding.message}\n${occurrence}`;
  return createHash("sha256").update(text).digest("hex").slice(0, 32);
}

/**
 * One SARIF log for a check result: a single run of the `plantuml-studio` driver. `rules` holds the codes that
 * appear in this result, sorted. Fingerprints leave the line out, so moving a finding does not make it new; the
 * same code and message in one file are told apart by their order.
 */
export function formatSarif(result: CheckResult, version: string): string {
  const codes = [...new Set(result.findings.map((finding) => finding.code))].sort(compareStrings);
  const ruleIndex = new Map(codes.map((code, index) => [code, index]));
  const seen = new Map<string, number>();
  const results = result.findings.map((finding) => {
    const key = `${finding.code}\n${finding.file}\n${finding.message}`;
    const occurrence = seen.get(key) ?? 0;
    seen.set(key, occurrence + 1);
    const region =
      finding.line === undefined ? undefined : { startLine: finding.line, startColumn: finding.column ?? 1 };
    return {
      ruleId: finding.code,
      ruleIndex: ruleIndex.get(finding.code)!,
      level: LEVEL[finding.severity],
      message: { text: sanitizeDisplayText(finding.message) },
      ...(hasLocation(finding)
        ? {
            locations: [
              {
                physicalLocation: {
                  artifactLocation: { uri: artifactUri(finding.file) },
                  ...(region === undefined ? {} : { region }),
                },
              },
            ],
          }
        : {}),
      partialFingerprints: { [FINGERPRINT_KEY]: fingerprint(finding, occurrence) },
    };
  });
  const log = {
    $schema: SARIF_SCHEMA,
    version: SARIF_VERSION,
    runs: [
      {
        tool: {
          driver: {
            name: "plantuml-studio",
            version,
            informationUri: INFORMATION_URI,
            rules: codes.map((code) => ({ id: code, name: code, shortDescription: { text: describeCode(code) } })),
          },
        },
        results,
      },
    ],
  };
  return `${JSON.stringify(log, null, 2)}\n`;
}
