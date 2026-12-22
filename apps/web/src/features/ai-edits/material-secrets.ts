/**
 * A warning, not a filter: finds things in pasted material that look like secrets. It reports the kind and the
 * line, never the value.
 *
 * Every pattern runs in linear time: each one starts with fixed text and counts a bounded number of characters,
 * or may only start at the beginning of a name or of the line, so a long hostile line is read a bounded number
 * of times.
 */
export interface MaterialSecret {
  /** What kind of thing, in words. */
  kind: string;
  /** 1-based. */
  line: number;
}

const PRIVATE_KEY = /-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----/;

/** Well-known token formats. */
const TOKENS: readonly RegExp[] = [
  /(?<![A-Za-z0-9])(?:AKIA|ASIA)[0-9A-Z]{16}(?![0-9A-Z])/,
  /(?<![A-Za-z0-9])gh[pousr]_[A-Za-z0-9]{36}/,
  /(?<![A-Za-z0-9])github_pat_[A-Za-z0-9_]{22}/,
  /(?<![A-Za-z0-9])glpat-[A-Za-z0-9_-]{20}/,
  /(?<![A-Za-z0-9])xox[abprs]-[0-9]{6}[A-Za-z0-9-]{6}/,
  /(?<![A-Za-z0-9_-])sk-(?:ant-|proj-|svcacct-)[A-Za-z0-9_-]{20}/,
  /(?<![A-Za-z0-9_-])sk-(?=[A-Za-z]{0,30}[0-9])[A-Za-z0-9]{32}/,
  /(?<![A-Za-z0-9])[sr]k_live_[A-Za-z0-9]{16}/,
  /(?<![A-Za-z0-9])xai-[A-Za-z0-9]{32}/,
  /(?<![A-Za-z0-9])npm_[A-Za-z0-9]{36}/,
  /(?<![A-Za-z0-9])AIza[0-9A-Za-z_-]{35}/,
  /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8}/,
  // A literal bearer token in a header. It must hold a digit, so that words and `xxxx...` do not count.
  /(?<![A-Za-z-])authorization["']?\s{0,4}[:=]\s{0,4}["'`]?bearer\s{1,4}(?=[A-Za-z._~+/=-]{0,200}[0-9])[A-Za-z0-9._~+/=-]{20}/i,
];

/** `scheme://user:password@host`. The bounded lengths keep the work per start position bounded. */
const URL_PASSWORD = /(?<![A-Za-z0-9+.-])[A-Za-z][A-Za-z0-9+.-]{1,30}:\/\/[^\s:@/"'`]{0,100}:([^\s@/"'`]{1,100})@/g;
/** `Server=...;Password=...` and Azure's `AccountKey=...`. */
const CONNECTION_HOST = /(?:^|[;"'`?&])\s{0,4}(?:server|data source|host|user id|uid|accountname)\s{0,4}=/i;
const CONNECTION_PASSWORD = /(?:^|[;"'`?&])\s{0,4}(?:password|pwd)\s{0,4}=\s{0,4}([^;&\s"'`]{1,200})/i;
const ACCOUNT_KEY = /AccountKey=[A-Za-z0-9+/]{20}/;

const SECRET_NAME =
  /(?:password|passwd|passphrase|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|secret[_-]?key)$/i;
/**
 * `name = "value"`, `"name": "value"`, `name: string = 'value'`. A name may only start where no name character
 * precedes it, so each run of name characters is read once.
 */
const QUOTED_ASSIGNMENT =
  /(?<![A-Za-z0-9_.-])([A-Za-z_][A-Za-z0-9_.-]*)["']?\s*(?::\s*[A-Za-z]{1,20}\s*=|:=|=>|[:=])\s*(["'`])((?:(?!\2)[^\\]){3,200})\2/g;
/**
 * A whole line with an unquoted value: `NAME=value` and `NAME: value` (environment, Compose and CI files, with a
 * leading `- ` in lists), and `dotted.name=value` or `name = value` (properties and ini files).
 */
const UNQUOTED_LINE =
  /^\s*(?:-\s+)?(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)([ \t]*)([:=])([ \t]*)([^\s"'`#][^\s"'`]{2,199})(?:\s+#.*)?\s*$/;
/** A call, index, block or end of statement: the value is code, not a literal. */
const CODE_VALUE = /[()[\]{}]|[;,]$/;
/** `process.env.NAME`, `config.password`: a reference. */
const MEMBER_VALUE = /^[A-Za-z_$][\w$]*(?:\??\.[A-Za-z_$][\w$]*)+$/;
const TYPE_NAME = /^(?:number|int|integer|boolean|bool|bytes|buffer|uint8array|secretstr|any|unknown|never|object)$/i;

/** Values that stand for a secret without being one. */
const PLACEHOLDER =
  /^(?:\$.*|%.*|<.*>|\{.*\}|\[.*\]|\*+|x+|\.+|string|str|text|password|passwd|secret|token|varchar|null|none|undefined|true|false|changeme|redacted|example)$/i;

function isValue(value: string, name: string): boolean {
  // A sentence is a label or a message, and a value that repeats the name is a field name.
  return !/\s/.test(value) && !PLACEHOLDER.test(value) && value.toLowerCase() !== name.toLowerCase();
}

/**
 * Unquoted lower-case YAML (`password: hunter2x`) is deliberately not flagged: it cannot be told from a type
 * annotation or a schema (`password: string`).
 */
function hasUnquotedSecret(line: string): boolean {
  const match = UNQUOTED_LINE.exec(line);
  if (!match) return false;
  const [, name, before, operator, after, value] = match as unknown as string[];
  if (!SECRET_NAME.test(name!) || !isValue(value!, name!)) return false;
  const upper = /^[A-Z][A-Z0-9_]*$/.test(name!);
  const tight = !before && !after;
  // An environment file takes the value literally.
  if (upper && operator === "=" && tight) return true;
  if (CODE_VALUE.test(value!) || MEMBER_VALUE.test(value!)) return false;
  if (operator === ":") return upper && !TYPE_NAME.test(value!);
  if (/^(?:this|self)\./.test(name!) || name!.slice(name!.lastIndexOf(".") + 1) === value) return false;
  // `spring.datasource.password=value` is a properties line. Otherwise a bare word may be a variable
  // (`password = input`), so the value needs a digit or a symbol.
  return (tight && name!.includes(".")) || /[0-9!@%^*]/.test(value!);
}

function kindsIn(line: string): string[] {
  const found: string[] = [];
  if (PRIVATE_KEY.test(line)) found.push("a private key");
  if (TOKENS.some((pattern) => pattern.test(line))) found.push("an access token or API key");
  const inUrl = [...line.matchAll(URL_PASSWORD)].some((match) => !PLACEHOLDER.test(match[1]!));
  const pair = CONNECTION_HOST.test(line) ? CONNECTION_PASSWORD.exec(line) : null;
  if (inUrl || (pair && !PLACEHOLDER.test(pair[1]!)) || ACCOUNT_KEY.test(line))
    found.push("a password in a connection string");
  const assigned =
    [...line.matchAll(QUOTED_ASSIGNMENT)].some(
      (match) => SECRET_NAME.test(match[1]!) && isValue(match[3]!, match[1]!),
    ) || hasUnquotedSecret(line);
  if (assigned && !found.length) found.push("a password or secret value");
  return found;
}

export function findMaterialSecrets(material: string): MaterialSecret[] {
  return material.split("\n").flatMap((text, index) => kindsIn(text).map((kind) => ({ kind, line: index + 1 })));
}

const SHOWN = 5;

/** The warning shown at the field, or an empty string. */
export function secretWarning(found: readonly MaterialSecret[]): string {
  if (!found.length) return "";
  const listed = found.slice(0, SHOWN).map((secret) => `${secret.kind} (line ${secret.line})`);
  const rest = found.length - listed.length;
  return `This may contain secrets: ${listed.join(", ")}${rest ? `, and ${rest} more` : ""}. Check before you send or copy it.`;
}
