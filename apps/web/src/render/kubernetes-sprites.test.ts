import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decodeZ } from "./tupadr3-icons";
import { KUBERNETES_LABELS, isKubernetesSpriteTarget, parseKubernetesSprites } from "./kubernetes-sprites";

const file = (name: string) =>
  readFileSync(new URL(`./stdlib/kubernetes/${name}.puml`, import.meta.url), "utf8").replace(/\r\n?/g, "\n");

describe("Kubernetes sprite index", () => {
  it("reads every sprite of the bundled default file, each decoding to its pixel count", () => {
    const sprites = parseKubernetesSprites(file("k8s-sprites-unlabeled-25pct"));
    expect(sprites).toHaveLength(33);
    expect(sprites.map((s) => s.name)).toEqual(
      expect.arrayContaining(["pod", "svc", "deploy", "ing", "node", "c_role"]),
    );
    for (const sprite of sprites) {
      expect([sprite.width, sprite.height]).toEqual([64, 63]);
      expect(decodeZ(sprite.z)).toHaveLength(64 * 63);
    }
  });

  it("has a label for every sprite of the default file", () => {
    for (const sprite of parseKubernetesSprites(file("k8s-sprites-unlabeled-25pct")))
      expect(KUBERNETES_LABELS[sprite.name], sprite.name).toBeTruthy();
  });

  it("ignores lines that are not sprite blocks", () => {
    expect(
      parseKubernetesSprites("skinparam x {\n}\nsprite $a [2x1/16z] {\nAB\nCD\n}\nsprite $b [bad] {\nx\n}"),
    ).toEqual([{ name: "a", width: 2, height: 1, z: "ABCD" }]);
  });

  it("recognises the sprite files among include targets", () => {
    expect(isKubernetesSpriteTarget("kubernetes/k8s-sprites-labeled-full")).toBe(true);
    expect(isKubernetesSpriteTarget(" Kubernetes/K8S-Sprites-Unlabeled-25pct ")).toBe(true);
    expect(isKubernetesSpriteTarget("kubernetes/k8s-skinparam")).toBe(false);
    expect(isKubernetesSpriteTarget("tupadr3/common")).toBe(false);
  });
});
