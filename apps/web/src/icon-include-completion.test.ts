import { CompletionContext } from "@codemirror/autocomplete";
import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { iconIncludeCompletions, withIconIncludeCompletions } from "./icon-include-completion";

async function complete(doc: string, explicit = false) {
  const context = new CompletionContext(EditorState.create({ doc }), doc.length, explicit);
  return await iconIncludeCompletions(context);
}

describe("icon include completion", () => {
  it("offers common and the two sets after <tupadr3/", async () => {
    const result = await complete("@startuml\n!include <tupadr3/");
    expect(result?.options.map((option) => option.label)).toEqual([
      "common",
      "font-awesome-5",
      "material",
      "devicons",
      "devicons2",
    ]);
    expect(result?.options[1]?.detail).toBe("Font Awesome 5 Free, CC BY 4.0");
    expect(result?.from).toBe("@startuml\n!include <tupadr3/".length);
  });

  it("filters the first part by what was typed", async () => {
    const doc = "!include <tupadr3/fo";
    const result = await complete(doc);
    expect(result?.from).toBe(doc.length - 2);
  });

  it("offers icon names with the licence credit once a set is chosen", async () => {
    const doc = "!include_once <tupadr3/font-awesome-5/us";
    const result = await complete(doc);
    expect(result?.from).toBe(doc.length - 2);
    const user = result?.options.find((option) => option.label === "user");
    expect(user).toMatchObject({ detail: "Font Awesome 5 Free, CC BY 4.0", info: 'FA5_USER(alias, "label")' });
    expect(result?.options.length).toBeGreaterThan(1000);
    const devicons = await complete("!include <tupadr3/devicons/gi");
    expect(devicons?.options.find((option) => option.label === "git")).toMatchObject({
      detail: "Devicons, MIT",
      info: 'DEV_GIT(alias, "label")',
    });
    const devicons2 = await complete("!include <tupadr3/devicons2/gi");
    expect(devicons2?.options.find((option) => option.label === "git")).toMatchObject({
      detail: "Devicon, MIT",
      info: 'DEV2_GIT(alias, "label")',
    });
    const material = await complete("!include <tupadr3/material/");
    expect(material?.options.find((option) => option.label === "home")?.detail).toBe(
      "Material Design Icons, Apache 2.0",
    );
  });

  it("offers the bundled Kubernetes files after <kubernetes/", async () => {
    const doc = "!include <kubernetes/k8s-sprites-u";
    const result = await complete(doc);
    expect(result?.from).toBe(doc.length - "k8s-sprites-u".length);
    expect(result?.options.map((option) => option.label).sort()).toEqual([
      "k8s-skinparam",
      "k8s-sprites-labeled-25pct",
      "k8s-sprites-labeled-50pct",
      "k8s-sprites-labeled-full",
      "k8s-sprites-unlabeled-25pct",
      "k8s-sprites-unlabeled-50pct",
      "k8s-sprites-unlabeled-full",
    ]);
    expect(result?.options.find((option) => option.label === "k8s-sprites-unlabeled-25pct")?.detail).toBe(
      "Kubernetes sprites, Apache 2.0",
    );
    expect(await complete("!include <kubernetes/k8s-skinparam>")).toBeNull();
  });

  it("offers the bootstrap file after <bootstrap/ and <bootstrap1.13.1/", async () => {
    for (const doc of ["!include <bootstrap/", "!include_once <Bootstrap1.13.1/boo"]) {
      const result = await complete(doc);
      expect(
        result?.options.map((option) => option.label),
        doc,
      ).toEqual(["bootstrap"]);
      expect(result?.options[0]?.detail).toBe("Bootstrap Icons, MIT");
      expect(result?.from).toBe(doc.length - (doc.endsWith("boo") ? 3 : 0));
    }
    expect(await complete("!include <bootstrap/bootstrap>")).toBeNull();
  });

  it("offers the bootstrap icon names inside a <$bi- sprite reference", async () => {
    const doc = 'rectangle "<$bi-pers';
    const result = await complete(doc);
    expect(result?.from).toBe(doc.length - 4);
    expect(result?.options.length).toBe(1789);
    const labels = new Set(result?.options.map((option) => option.label));
    expect(labels.has("gear")).toBe(false);
    expect(labels.has("puzzle")).toBe(false);
    expect(labels.has("house")).toBe(true);
    expect(result?.options.find((option) => option.label === "person-fill")).toMatchObject({
      detail: "Bootstrap Icons, MIT",
      info: expect.stringContaining("<$bi-person-fill>"),
    });
    expect(await complete('rectangle "<$bi-person-fill>')).toBeNull();
    expect(await complete("A -> B : <$other-")).toBeNull();
  });

  it("stays out of the way for other sets, other libraries and other lines", async () => {
    for (const doc of [
      "!include <tupadr3/govicons/",
      "!include <C4/",
      "!include tupadr3/",
      "A -> B : <tupadr3/",
      "!include <tupadr3/font-awesome-5/user>",
    ])
      expect(await complete(doc), doc).toBeNull();
  });

  it("falls back to the language completions elsewhere", () => {
    const fallback = { from: 0, options: [{ label: "x" }] };
    const wrapped = withIconIncludeCompletions(() => fallback);
    const context = new CompletionContext(EditorState.create({ doc: "A -> B" }), 6, true);
    expect(wrapped(context)).toBe(fallback);
  });
});
