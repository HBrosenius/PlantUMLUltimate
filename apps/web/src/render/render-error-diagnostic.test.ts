import { describe, expect, it } from "vitest";
import { renderErrorDiagnostic } from "./render-error-diagnostic";

const error = "Syntax Error? (Assumed diagram type: sequence) — line 3: nonsense ???";
const source = "@startuml\nA -> B\nnonsense ???\n@enduml";

describe("renderErrorDiagnostic", () => {
  it("places the engine's syntax error on its line", () => {
    const diagnostic = renderErrorDiagnostic(error, source, []);
    expect(diagnostic).toMatchObject({ from: 17, to: 29, severity: "error", source: "render" });
    expect(source.slice(diagnostic?.from, diagnostic?.to)).toBe("nonsense ???");
  });

  it("stays quiet when something already covers that line", () => {
    expect(renderErrorDiagnostic(error, source, [{ from: 20, to: 22 }])).toBeUndefined();
  });

  it("reports a line the editor merely preserves, since nothing covers it but its own range", () => {
    // Preserved ranges are no longer passed as covered; only a real diagnostic on the line suppresses the report.
    expect(renderErrorDiagnostic(error, source, [{ from: 0, to: 5 }])).toMatchObject({ from: 17, to: 29 });
  });

  it("ignores other errors, included files and out-of-range lines", () => {
    expect(renderErrorDiagnostic(undefined, source, [])).toBeUndefined();
    expect(renderErrorDiagnostic("Render failed", source, [])).toBeUndefined();
    expect(renderErrorDiagnostic("Syntax Error? — line 3 in theme.puml: x", source, [])).toBeUndefined();
    expect(renderErrorDiagnostic("Syntax Error? — line 99: x", source, [])).toBeUndefined();
  });
});
