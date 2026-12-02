import { describe, expect, it } from "vitest";
import { setWbsTitle, wbsTitleOf } from "./wbs-settings";

describe("WBS title settings", () => {
  const source = "@startwbs\nleft to right direction\n* Root\n** Plan\nright side\n** Build\n@endwbs";

  it("reads the first one-line title", () => {
    expect(wbsTitleOf("@startwbs\ntitle  Roadmap \n* Root\n@endwbs")).toBe("Roadmap");
    expect(wbsTitleOf(source)).toBe("");
  });

  it("adds a title right after the start line and nothing else", () => {
    expect(setWbsTitle(source, "Roadmap")).toBe(
      "@startwbs\ntitle Roadmap\nleft to right direction\n* Root\n** Plan\nright side\n** Build\n@endwbs",
    );
  });

  it("replaces a title in place and keeps direction and side lines", () => {
    const withTitle = "@startwbs\nleft to right direction\ntitle Old\n* Root\nright side\n** Build\n@endwbs";
    expect(setWbsTitle(withTitle, "New")).toBe(
      "@startwbs\nleft to right direction\ntitle New\n* Root\nright side\n** Build\n@endwbs",
    );
  });

  it("removes a cleared title and keeps CRLF line endings", () => {
    const crlf = "@startwbs\r\ntitle Old\r\nright side\r\n* Root\r\n@endwbs";
    expect(setWbsTitle(crlf, "  ")).toBe("@startwbs\r\nright side\r\n* Root\r\n@endwbs");
  });

  it("changes nothing when the title is the same or there is nothing to anchor to", () => {
    const withTitle = "@startwbs\ntitle  Same  \n* Root\n@endwbs";
    expect(setWbsTitle(withTitle, "Same")).toBe(withTitle);
    expect(setWbsTitle(source, "")).toBe(source);
    expect(setWbsTitle("* Root", "Anything")).toBe("* Root");
  });
});
