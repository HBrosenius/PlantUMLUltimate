import { describe, expect, it } from "vitest";
import {
  bootstrapEntries,
  diagramAcceptsIcons,
  iconEntries,
  iconLabel,
  iconMacroName,
  insertIcon,
  kubernetesEntries,
  normalizeIconSearch,
  offsetOfLineColumn,
  searchIcons,
  spriteMaskPixels,
  uniqueIconAlias,
} from "./icon-picker";

const entries = [
  ...iconEntries("font-awesome-5", ["user", "user-circle", "users", "database", "arrow_circle_left"]),
  ...iconEntries("material", ["account_circle", "person", "user_add", "3d_rotation"]),
  ...iconEntries("devicons", ["git", "docker"]),
  ...iconEntries("devicons2", ["git", "git_wordmark"]),
];

describe("icon search", () => {
  it("ignores case, underscores, hyphens and spaces", () => {
    expect(normalizeIconSearch(" Arrow-Circle_left ")).toBe("arrowcircleleft");
    for (const query of ["arrow circle", "arrow-circle", "ARROW_CIRCLE", "arrowcircle"])
      expect(searchIcons(entries, query, "", 10).shown.map((e) => e.name)).toEqual(["arrow_circle_left"]);
  });

  it("ranks an exact name, then prefixes, then other substrings", () => {
    const names = searchIcons(entries, "user", "", 10).shown.map((e) => `${e.set}:${e.name}`);
    expect(names).toEqual([
      "font-awesome-5:user",
      "font-awesome-5:user-circle",
      "material:user_add",
      "font-awesome-5:users",
    ]);
    expect(searchIcons(entries, "circle", "", 10).shown.map((e) => e.name)).toEqual([
      "account_circle",
      "arrow_circle_left",
      "user-circle",
    ]);
  });

  it("filters by set and caps the shown results while counting all matches", () => {
    expect(searchIcons(entries, "", "material", 10).total).toBe(4);
    expect(searchIcons(entries, "git", "devicons", 10).shown.map((e) => `${e.set}:${e.name}`)).toEqual([
      "devicons:git",
    ]);
    expect(searchIcons(entries, "git", "devicons2", 10).shown.map((e) => e.name)).toEqual(["git", "git_wordmark"]);
    const capped = searchIcons(entries, "", "", 3);
    expect(capped.shown).toHaveLength(3);
    expect(capped.total).toBe(entries.length);
    expect(searchIcons(entries, "nothing here", "", 3)).toEqual({ shown: [], total: 0 });
  });
});

describe("icon naming", () => {
  it("builds macro names, labels and unique aliases", () => {
    expect(iconMacroName("font-awesome-5", "user")).toBe("FA5_USER");
    expect(iconMacroName("material", "3d_rotation")).toBe("MATERIAL_3D_ROTATION");
    expect(iconMacroName("devicons", "git")).toBe("DEV_GIT");
    expect(iconMacroName("devicons2", "git_wordmark")).toBe("DEV2_GIT_WORDMARK");
    expect(iconLabel("arrow_circle-left")).toBe("Arrow circle left");
    expect(uniqueIconAlias("@startuml\n@enduml", "user")).toBe("user_icon");
    expect(uniqueIconAlias("user_icon --> x", "user")).toBe("user_icon2");
    expect(uniqueIconAlias("USER_ICON and user_icon2", "user")).toBe("user_icon3");
    expect(uniqueIconAlias("", "3d_rotation")).toBe("i3d_rotation_icon");
    expect(uniqueIconAlias("", "user-circle")).toBe("user_circle_icon");
  });
});

describe("insertIcon", () => {
  const user = ["font-awesome-5", "user"] as const;

  it("adds both includes after @startuml and the macro at the end of the diagram", () => {
    const source = "@startuml\nA --> B\n@enduml";
    const result = insertIcon(source, 0, ...user);
    expect(result.source).toBe(
      [
        "@startuml",
        "!include <tupadr3/common>",
        "!include <tupadr3/font-awesome-5/user>",
        "A --> B",
        'FA5_USER(user_icon, "User")',
        "@enduml",
      ].join("\n"),
    );
    expect(result.addedIncludes).toEqual(["!include <tupadr3/common>", "!include <tupadr3/font-awesome-5/user>"]);
  });

  it("puts the macro below the cursor line, or on a blank cursor line", () => {
    const source = "@startuml\nA --> B\n\nC --> D\n@enduml";
    const below = insertIcon(source, source.indexOf("A --> B") + 2, ...user).source.split("\n");
    expect(below.indexOf('FA5_USER(user_icon, "User")')).toBe(below.indexOf("A --> B") + 1);
    const blank = insertIcon(source, source.indexOf("\n\n") + 1, ...user).source.split("\n");
    expect(blank.slice(blank.indexOf("A --> B"), blank.indexOf("C --> D"))).toEqual([
      "A --> B",
      'FA5_USER(user_icon, "User")',
    ]);
  });

  it("adds only the includes that are missing, after the existing includes", () => {
    const source = [
      "@startuml",
      "!include <tupadr3/common>",
      "!include <tupadr3/font-awesome-5/database>",
      'FA5_DATABASE(db, "Orders")',
      "@enduml",
    ].join("\n");
    const result = insertIcon(source, source.length, ...user);
    expect(result.source.split("\n")).toEqual([
      "@startuml",
      "!include <tupadr3/common>",
      "!include <tupadr3/font-awesome-5/database>",
      "!include <tupadr3/font-awesome-5/user>",
      'FA5_DATABASE(db, "Orders")',
      'FA5_USER(user_icon, "User")',
      "@enduml",
    ]);
    expect(result.addedIncludes).toEqual(["!include <tupadr3/font-awesome-5/user>"]);
  });

  it("does not repeat includes that are already there, in any case", () => {
    const source = "@startuml\n!INCLUDE <tupadr3/common>\n!include  <TUPADR3/font-awesome-5/User>\n@enduml";
    const result = insertIcon(source, 0, ...user);
    expect(result.addedIncludes).toEqual([]);
    expect(result.source.split("\n")).toEqual([
      "@startuml",
      "!INCLUDE <tupadr3/common>",
      "!include  <TUPADR3/font-awesome-5/User>",
      'FA5_USER(user_icon, "User")',
      "@enduml",
    ]);
  });

  it("uses the Material prefix and a fresh alias", () => {
    const result = insertIcon("@startuml\nhome_icon\n@enduml", 10, "material", "home");
    expect(result.macro).toBe('MATERIAL_HOME(home_icon2, "Home")');
    expect(result.source).toContain("!include <tupadr3/material/home>");
  });

  it("handles a source without @startuml and one with CRLF-free trailing newline", () => {
    expect(insertIcon("A --> B\n", 0, ...user).source).toBe(
      [
        "!include <tupadr3/common>",
        "!include <tupadr3/font-awesome-5/user>",
        "A --> B",
        'FA5_USER(user_icon, "User")',
        "",
      ].join("\n"),
    );
    expect(insertIcon("", 0, ...user).source.split("\n")).toContain('FA5_USER(user_icon, "User")');
  });

  it("puts the macro before @enduml when the cursor is outside the diagram", () => {
    const source = "@startuml\nA --> B\n@enduml\n";
    const lines = insertIcon(source, source.length, ...user).source.split("\n");
    expect(lines.slice(-3)).toEqual(['FA5_USER(user_icon, "User")', "@enduml", ""]);
  });
});

describe("Kubernetes icons", () => {
  const pod = ["kubernetes", "pod"] as const;

  it("names the sprite reference, the label and the search words", () => {
    expect(iconMacroName(...pod)).toBe("<$pod>");
    expect(iconLabel("svc", "kubernetes")).toBe("Service");
    expect(iconLabel("something_else", "kubernetes")).toBe("Something else");
    const found = searchIcons(kubernetesEntries(["svc", "pod", "deploy"]), "service", "", 10).shown;
    expect(found.map((e) => e.name)).toEqual(["svc"]);
    expect(searchIcons(kubernetesEntries(["svc", "pod"]), "svc", "kubernetes", 10).shown[0]?.name).toBe("svc");
  });

  it("adds the default sprite include and a rectangle with the sprite in its label", () => {
    const result = insertIcon("@startuml\nA --> B\n@enduml", 0, ...pod);
    expect(result.source.split("\n")).toEqual([
      "@startuml",
      "!include <kubernetes/k8s-sprites-unlabeled-25pct>",
      "A --> B",
      'rectangle "<$pod>\\nPod" as pod_icon',
      "@enduml",
    ]);
    expect(result.addedIncludes).toEqual(["!include <kubernetes/k8s-sprites-unlabeled-25pct>"]);
  });

  it("does not add the include when any Kubernetes sprite file is already included", () => {
    for (const file of ["k8s-sprites-labeled-full", "K8S-Sprites-Unlabeled-25pct"]) {
      const source = `@startuml\n!include <kubernetes/${file}>\n@enduml`;
      const result = insertIcon(source, 0, "kubernetes", "svc");
      expect(result.addedIncludes).toEqual([]);
      expect(result.source.split("\n")).toEqual([
        "@startuml",
        `!include <kubernetes/${file}>`,
        'rectangle "<$svc>\\nService" as svc_icon',
        "@enduml",
      ]);
    }
  });

  it("is not satisfied by the skinparam file and adds no tupadr3 include", () => {
    const source = "@startuml\n!include <kubernetes/k8s-skinparam>\n@enduml";
    const result = insertIcon(source, 0, ...pod);
    expect(result.addedIncludes).toEqual(["!include <kubernetes/k8s-sprites-unlabeled-25pct>"]);
    expect(result.source).not.toContain("tupadr3");
  });
});

describe("Bootstrap icons", () => {
  it("names the sprite reference and label, and finds icons by name", () => {
    expect(iconMacroName("bootstrap", "person-fill")).toBe("<$bi-person-fill>");
    expect(iconLabel("person-fill", "bootstrap")).toBe("Person fill");
    const found = searchIcons(
      bootstrapEntries(["person-fill", "person", "gear"]),
      "person fill",
      "bootstrap",
      10,
    ).shown;
    expect(found.map((entry) => entry.name)).toEqual(["person-fill"]);
    expect(searchIcons(bootstrapEntries(["gear"]), "gear", "font-awesome-5", 10).total).toBe(0);
  });

  it("adds the bootstrap include and a rectangle with the sprite in its label", () => {
    const result = insertIcon("@startuml\nA --> B\n@enduml", 0, "bootstrap", "gear-fill");
    expect(result.source.split("\n")).toEqual([
      "@startuml",
      "!include <bootstrap/bootstrap>",
      "A --> B",
      'rectangle "<$bi-gear-fill>\\nGear fill" as gear_fill_icon',
      "@enduml",
    ]);
    expect(result.addedIncludes).toEqual(["!include <bootstrap/bootstrap>"]);
  });

  it("does not repeat the include, in any spelling, and never adds tupadr3 common", () => {
    for (const include of ["!include <bootstrap/bootstrap>", "!include_once <Bootstrap1.13.1/Bootstrap>"]) {
      const result = insertIcon(`@startuml\n${include}\n@enduml`, 0, "bootstrap", "0-circle");
      expect(result.addedIncludes).toEqual([]);
      expect(result.source.split("\n")).toEqual([
        "@startuml",
        include,
        'rectangle "<$bi-0-circle>\\n0 circle" as i0_circle_icon',
        "@enduml",
      ]);
    }
  });
});

describe("helpers", () => {
  it("maps a line and column to an offset and clamps it", () => {
    expect(offsetOfLineColumn("ab\ncd", 2, 2)).toBe(4);
    expect(offsetOfLineColumn("ab\ncd", 9, 1)).toBe(5);
    expect(offsetOfLineColumn("ab\ncd", 1, 99)).toBe(2);
  });

  it("turns gray levels into black pixels whose opacity is the level", () => {
    expect([...spriteMaskPixels(Uint8Array.from([0, 15, 8]))]).toEqual([0, 0, 0, 0, 0, 0, 0, 255, 0, 0, 0, 136]);
  });

  it("is offered only for diagrams that accept the icon rectangles", () => {
    expect(["component", "usecase", "c4"].every(diagramAcceptsIcons)).toBe(true);
    expect(["gantt", "sequence", "class", "activity", "mindmap", "wbs"].some(diagramAcceptsIcons)).toBe(false);
  });
});
