import { TUPADR3_SET_CREDITS, tupadr3Target } from "./render/tupadr3-library";

/**
 * What an `!include` line brings into a C4 diagram, so the C4 checks know when to stay quiet. Only an include
 * whose content is unknown (a file, another diagram) might define more macros or aliases. The C4 library and the
 * bundled icon sets are known, and every other library or URL is blocked, so it defines nothing.
 */
export type C4IncludeEffect =
  { kind: "c4" } | { kind: "icons"; declares: string[] } | { kind: "blocked" } | { kind: "unknown" };

const INCLUDE = /^\s*!\s*include\w*\s+(\S.*)$/i;
const URL_TARGET = /^"?[a-z][a-z0-9+.-]*:\/\//i;

/** The effect of one source line, or undefined when it is not an include. */
export function c4IncludeEffect(line: string): C4IncludeEffect | undefined {
  const target = INCLUDE.exec(line)?.[1]?.trim();
  if (target === undefined) return undefined;
  if (/<C4\/|C4-PlantUML/i.test(target)) return { kind: "c4" };
  const angled = /^<([^<>]+)>/.exec(target);
  if (angled) {
    const icon = tupadr3Target(angled[1]!);
    if (!icon) return { kind: "blocked" };
    if (icon.kind === "common") return { kind: "icons", declares: ["entity"] };
    const prefix = TUPADR3_SET_CREDITS[icon.set]!.prefix;
    return { kind: "icons", declares: [`${prefix}_${icon.name}`.toLowerCase()] };
  }
  if (URL_TARGET.test(target)) return { kind: "blocked" };
  return { kind: "unknown" };
}

/** True when some include of unknown content could define C4 macros or aliases the checks don't see. */
export function hasUnknownInclude(source: string): boolean {
  return source.split("\n").some((line) => c4IncludeEffect(line)?.kind === "unknown");
}
