// The bundled tupadr3 icon sets (see apps/web/src/render/stdlib/tupadr3/README.md). This is the pure naming half of
// the app's tupadr3 library: which sets exist and which angled include target names one. The data loaders stay in
// the app, so the C4 checks can run in Node without bundling any icon data.

/** What the user is told about each bundled set; `prefix` is the macro prefix, as in `FA5_USER`. */
export const TUPADR3_SET_CREDITS: Readonly<Record<string, { name: string; licence: string; prefix: string }>> = {
  "font-awesome-5": { name: "Font Awesome 5 Free", licence: "CC BY 4.0", prefix: "FA5" },
  material: { name: "Material Design Icons", licence: "Apache 2.0", prefix: "MATERIAL" },
  devicons: { name: "Devicons", licence: "MIT", prefix: "DEV" },
  devicons2: { name: "Devicon", licence: "MIT", prefix: "DEV2" },
};

export type Tupadr3Target = { kind: "common" } | { kind: "icon"; set: string; name: string };

const NAME = /^[a-z0-9_-]{1,80}$/;

/**
 * The bundled item an angled include target names (the text between `<` and `>`), or undefined for anything
 * else, which stays blocked. Names are matched case-insensitively, like the C4 library.
 */
export function tupadr3Target(target: string): Tupadr3Target | undefined {
  const parts = target
    .trim()
    .toLowerCase()
    .replace(/\.puml$/, "")
    .split("/");
  if (parts[0] !== "tupadr3") return undefined;
  if (parts.length === 2 && parts[1] === "common") return { kind: "common" };
  const set = parts[1];
  const name = parts[2];
  if (parts.length !== 3 || !set || !name || !Object.hasOwn(TUPADR3_SET_CREDITS, set) || !NAME.test(name))
    return undefined;
  return { kind: "icon", set, name };
}
