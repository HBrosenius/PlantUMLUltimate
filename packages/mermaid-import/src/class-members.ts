/**
 * Words that make the app read a line as another diagram family (`start` is an Activity step, `file x` a component) or
 * that the Class editor reads as a declaration. A member that starts with one is written behind `{field}`/`{method}`,
 * and a relationship end with such a name is quoted.
 */
const LINE_WORDS = new Set(
  [
    "class interface enum annotation abstract component database queue cloud node artifact file folder rectangle",
    "struct record exception protocol dataclass metaclass stereotype",
    "package namespace frame together note end title caption header footer legend skinparam hide show remove left top",
    "start stop detach kill if elseif endif switch case endswitch fork split repeat while endwhile state json yaml",
    "robust concise clock binary analog archimate nwdiag network object map entity circle diamond scale newpage page set",
  ]
    .join(" ")
    .split(" "),
);

export function startsLikeStatement(text: string): boolean {
  const word = /^[A-Za-z]+/.exec(text)?.[0].toLowerCase();
  return word !== undefined && LINE_WORDS.has(word) && !/^[\w]/.test(text.slice(word.length));
}

/** Mermaid writes generics between tildes, nested ones too: `List~List~int~~` becomes `List<List<int>>`. */
export function generics(text: string): string {
  let depth = 0;
  let out = "";
  for (let at = 0; at < text.length; at++) {
    if (text[at] !== "~") {
      out += text[at];
      continue;
    }
    const opens = /[\p{L}\p{N}_]/u.test(text[at - 1] ?? "") && /[\p{L}\p{N}_?[(]/u.test(text[at + 1] ?? "");
    if (opens) {
      depth++;
      out += "<";
    } else if (depth > 0) {
      depth--;
      out += ">";
    } else out += "~";
  }
  return depth === 0 ? out : text;
}

/**
 * One Mermaid class member as a PlantUML member line. A trailing `$` is static and `*` abstract; a method's return type
 * follows its `)` without a colon in Mermaid.
 */
export function plantMember(text: string): string {
  let rest = text.trim();
  const visibility = /^[+\-#~]/.exec(rest)?.[0] ?? "";
  rest = rest.slice(visibility.length).trim();
  let classifier = "";
  const takeClassifier = (value: string, at: number): string => {
    const mark = value.at(at);
    if (mark !== "$" && mark !== "*") return value;
    classifier = mark === "$" ? "{static} " : "{abstract} ";
    return (at === 0 ? value.slice(1) : value.slice(0, -1)).trim();
  };
  const close = rest.lastIndexOf(")");
  const isMethod = rest.indexOf("(") > 0 && close > rest.indexOf("(");
  if (isMethod) {
    const returns = takeClassifier(takeClassifier(rest.slice(close + 1).trim(), 0), -1)
      .replace(/^:/, "")
      .trim();
    rest = rest.slice(0, close + 1) + (returns ? ` : ${returns}` : "");
  } else if (rest.length > 1) rest = takeClassifier(rest, -1);
  const body = generics(rest);
  // A bare `__slots__` or `--` line is a separator in PlantUML.
  const guard =
    !visibility && !classifier && (startsLikeStatement(body) || /^(?:__|--|==|\.\.)/.test(body))
      ? isMethod
        ? "{method} "
        : "{field} "
      : "";
  return `${guard}${classifier}${visibility}${body}`;
}
