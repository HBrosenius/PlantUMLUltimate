/**
 * Sources for the state diagram SVG spike (S0). Each key becomes tests/fixtures/state-svg/<key>.puml and .svg.
 * Keep them small: every committed SVG is read by the unit tests.
 */
const wrap = (body) => `@startuml\n${body}\n@enduml`;

export const sources = {
  "01-simple": wrap(`state Idle\nstate Running\nIdle --> Running : start\nRunning --> Idle : stop`),
  "02-alias": wrap(`state "Waiting for review" as Waiting\nstate Done\nWaiting --> Done : approved`),
  "03-unicode": wrap(`state Zustände\nstate "Größe prüfen" as Prüfung\nZustände --> Prüfung\nPrüfung --> Zustände`),
  "04-implicit-and-case": wrap(`Idle --> idle2\nidle2 --> Busy\nstate Busy : working\nBusy : second line`),
  "05-composite-nested": wrap(
    `state Outer {\n  state Middle {\n    state Inner {\n      state Leaf\n    }\n    state Mid2\n  }\n  state Out2\n}\nLeaf --> Mid2\nMid2 --> Out2`,
  ),
  "06-initial-final-top": wrap(`[*] --> A\nA --> B\nB --> [*]`),
  "07-initial-final-composites": wrap(
    `[*] --> Top\nstate Top {\n  [*] --> X\n  X --> [*]\n}\nstate Other {\n  [*] --> Y\n  Y --> [*]\n}\nTop --> Other\nOther --> [*]`,
  ),
  "08-directions": wrap(`state A\nA -up-> B\nB -left-> C\nC -right-> D\nD -down-> E\nE -> F\nF --> G`),
  "09-self-parallel": wrap(`state A\nA --> A : again\nA --> B : one\nA --> B : two\nB --> A : back`),
  "10-to-composite": wrap(
    `state Comp {\n  state In1\n  state In2\n  In1 --> In2\n}\n[*] --> Comp\nComp --> After\nAfter --> In1\nOutside --> Comp`,
  ),
  "11-regions-dashed": wrap(
    `state Active {\n  state A1\n  state A2\n  A1 --> A2\n  --\n  state B1\n  state B2\n  B1 --> B2\n}`,
  ),
  "12-regions-vertical": wrap(`state Active {\n  state A1\n  A1 --> A2\n  ||\n  state B1\n  B1 --> B2\n}`),
  "13-choice": wrap(`state c <<choice>>\n[*] --> c\nc --> Yes : [ok]\nc --> No : [bad]`),
  "14-fork-join": wrap(`state f <<fork>>\nstate j <<join>>\n[*] --> f\nf --> P\nf --> Q\nP --> j\nQ --> j\nj --> [*]`),
  "15-end": wrap(`state Fin <<end>>\n[*] --> A\nA --> Fin`),
  "16-history": wrap(
    `state Comp {\n  state A\n  state B\n  A --> B\n}\n[*] --> Comp\nOther --> Comp[H]\nOther2 --> Comp[H*]\nComp --> Other`,
  ),
  "17-history-inside": wrap(`state Comp {\n  [H] --> A\n  state A\n  A --> B\n  [H*] --> B\n}`),
  "18-entry-exit": wrap(
    `state Comp {\n  state in1 <<entryPoint>>\n  state out1 <<exitPoint>>\n  state Mid\n  in1 --> Mid\n  Mid --> out1\n}\n[*] --> in1\nout1 --> [*]`,
  ),
  "19-pins": wrap(
    `state Comp {\n  state P1 <<inputPin>>\n  state P2 <<outputPin>>\n  state X <<expansionInput>>\n  state Y <<expansionOutput>>\n  state Z\n}`,
  ),
  "20-note-attached": wrap(`state A\nstate B\nA --> B\nnote left of A : left note\nnote right of B : right note`),
  "21-note-block": wrap(`state A\nA --> B\nnote right of A\n  first line\n  second line\nend note`),
  "22-note-floating": wrap(
    `state A\nstate B\nA --> B\nnote as N1\n  floating text\nend note\nN1 --> A\nnote "inline floating" as N2`,
  ),
  "23-note-on-link": wrap(`state A\nstate B\nA --> B : go\nnote on link\n  on the link\nend note`),
  "24-hide-empty": wrap(`hide empty description\nstate A\nstate B : described\nA --> B\nB --> C`),
  "25-left-to-right": wrap(`left to right direction\n[*] --> A\nA --> B\nB --> [*]`),
  "26-theme": wrap(`!theme cerulean\n[*] --> A\nA --> B : go\nstate C {\n  state D\n}\nB --> D`),
  "27-style": wrap(`<style>\nstateDiagram {\n  BackgroundColor lightyellow\n}\n</style>\n[*] --> A\nA --> B : go`),
  "28-sample": wrap(
    `title Order\n[*] --> Cart\nstate Cart : items\nCart --> Checkout : buy\nstate Checkout {\n  [*] --> Pay\n  Pay --> Ship : paid\n  Ship --> [*]\n}\nCheckout --> [*]\nCart -[#red,dashed]-> Cancelled : abort`,
  ),
  "29-same-name-scopes": wrap(
    `state P1 {\n  state Shared\n  [*] --> Shared\n}\nstate P2 {\n  state Shared\n  [*] --> Shared\n}\nP1 --> P2`,
  ),
  "30-child-from-outside": wrap(
    `state Parent {\n  state Child\n}\nstate Other\nOther --> Child\nOther --> Parent.Child\nParent.Child --> Other`,
  ),
  "32-name-chars": wrap(
    `state under_score\nstate CamelCase9\nstate Étoile\nstate 日本語\nstate "dash-name" as dash_name\nstate Wrap {\n  state Zoë\n}\nunder_score --> CamelCase9\nÉtoile --> 日本語\ndash_name --> Zoë`,
  ),
  "33-hide-empty-composite": wrap(
    `hide empty description\n[*] --> Top\nstate Top {\n  state In1\n  state In2 : described\n  In1 --> In2\n}\nstate c <<choice>>\nTop --> c\nc --> Top`,
  ),
  "34-initial-nested": wrap(
    `state Outer {
  state Inner {
    [*] --> Z
    Z --> [*]
  }
  [*] --> Inner
}`,
  ),
  "35-regions-three": wrap(
    `state Active {
  [*] --> A1
  --
  [*] --> B1
  --
  state C1
  C1 --> [*]
}`,
  ),
  "36-late-declaration": wrap(
    `Late --> Other
state Box {
  state Late
  state Early
}
Early --> Late`,
  ),
  "31-implicit-in-composite": wrap(`state Parent {\n  Fresh --> Fresh2\n}\nFresh --> Elsewhere`),
};
