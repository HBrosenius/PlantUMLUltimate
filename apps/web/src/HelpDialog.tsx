import { useRef, useState } from "react";
import { useDialogFocus } from "./use-dialog-focus";
import { isApplePlatform, modShortcut, optionShortcut } from "./platform-shortcuts";
import { DIAGRAM_CAPABILITIES, DIAGRAM_KIND_ORDER } from "@plantuml-studio/review-core";
import type { DiagramKind } from "./model";
import { trainingVideos } from "./training-videos";
import { appIdentity } from "./app-identity";
import thirdPartyCredits from "./third-party-credits.json";

type Topic = {
  title: string;
  group: "General" | "Editing" | DiagramKind;
  paragraphs: string[];
  example?: string;
  collapsible?: boolean;
};
type Shortcut = { keys: string; action: string; group: Topic["group"] };
/** The order other kinds' help follows the current kind's; unchanged from before the names moved to the registry. */
const HELP_KIND_ORDER: readonly DiagramKind[] = [
  "gantt",
  "sequence",
  "wbs",
  "kanban",
  "mindmap",
  "usecase",
  "class",
  "component",
  "activity",
  "c4",
  "state",
  "plantuml",
];
/** A kind group's display name, or the group itself for General and Editing. */
const groupName = (group: Topic["group"]): string =>
  DIAGRAM_KIND_ORDER.includes(group as DiagramKind) ? DIAGRAM_CAPABILITIES[group as DiagramKind].label : group;
const topics: Topic[] = [
  {
    title: "Quick tour",
    group: "General",
    collapsible: true,
    paragraphs: [
      "Use File → New to create a Blank diagram, a Simple starter, or a named example. Open loads an existing file. Use Insert to build your diagram and click an item to edit its properties.",
      "Code / Split / Diagram changes your view. View → Outline helps navigate; Commands finds actions. For Gantt plans, explore Reports, Forecast and What-if scenarios in Plan.",
    ],
  },
  {
    title: "What’s new",
    group: "General",
    collapsible: true,
    paragraphs: [
      "Named diagrams within documents, clearer save status, coordinator report presets for unassigned work, and simpler property panels. File → New now leads straight to creating, opening, or trying an example.",
    ],
  },
  {
    title: "Workspace controls",
    group: "General",
    paragraphs: [
      "File, Undo/Redo, Commands, Collaborate, Save, Settings (⚙) and Help (?) are in the top bar. The ribbon below has four tabs: Edit (history, copy/paste, source editing), Insert (add diagram elements), Plan (Gantt and WBS planning tools and linked diagrams) and View (Find, Outline, Issues, presentation and diagram settings). Code / Split / Diagram switch views above the canvas. On narrow windows ribbon groups collapse into named dropdowns, and the ▴ button collapses the ribbon. Change the app theme in Settings → Appearance or through Commands.",
      "File saving and browser autosave are separate. Saved to file confirms a file write; Download requested means a snapshot was sent to your browser downloads. Autosave in this browser restores local work after a reload, but it does not save your file. In browsers that can write files, File → Follow changes on disk (for a .puml or .plantuml tab) writes your edits to the file automatically and loads changes another program makes to it. Open Issues for errors, warnings and source that can only be edited in Code view.",
      "Fit sizes the diagram to its canvas, and a new diagram is fitted automatically until you zoom or pan. Two-finger scroll pans and pinch zooms the preview. View controls leave the source unchanged, while timeline scale and task edits change the diagram. Use Linked diagrams for WBS/Gantt synchronization and connection review.",
    ],
  },
  {
    title: "Source editing and diagnostics",
    group: "Editing",
    paragraphs: [
      "In the code editor, task, person, Sequence participant, Use Case, Class entity, Activity and WBS symbols highlight together. Use Rename symbol (F2) or right-click to Find references and navigate references.",
      "Names autocomplete from the document. Open the lightbulb on supported diagnostics to apply a quick fix. Explain error describes the current or next error; Previous error and Next error navigate diagnostics.",
      "Text fields keep their own undo and redo. Diagram copy, paste, duplicate and selection shortcuts apply when diagram elements have focus.",
    ],
  },
  {
    title: "AI assistant",
    group: "Editing",
    paragraphs: [
      "The AI assistant is off by default. Turn it on in Settings → AI assistant, read what is sent, and add an Anthropic API key from the Claude Console (platform.claude.com). A Claude Pro or Max subscription does not include API access. The key stays in memory unless you choose to remember it on this device, and Forget key removes it.",
      "Select lines in the source, a message or participant in a Sequence diagram, a task in a Gantt plan, an element, boundary or relationship in a C4 diagram, a state, transition or note in a State diagram, a node in a Mindmap or a WBS (its whole branch is sent), a card or a column of a Kanban board (a column is sent with its cards), a class, package, relationship or note in a Class diagram (a class is sent with its members), an actor, use case, package or relationship in a Use Case diagram, an action, partition (sent with its whole body), note or flow structure in an Activity diagram, a component, interface, container, connection or note in a Component diagram, then use Commands → Ask AI to change the selection…, right-click the item and choose Ask AI to change this…, or use the button in the task, C4, State, Mindmap, WBS, Kanban, Class, Use Case, Activity or Component properties panel. Describe the change, open What will be sent to see the exact text, and press Send. Cancel stops a request.",
      "The assistant only proposes. A proposal is checked first (it must parse and add no errors, and it is re-based onto edits you made meanwhile) and then shown as change groups with a before and after preview. Groups outside your selection start unchecked. Apply selected is one undo step. If the assistant needs more information it asks questions instead of guessing.",
    ],
  },
  {
    title: "Gantt interaction and scheduling",
    group: "gantt",
    paragraphs: [
      "Click a task box or name to open its inspector. Drag horizontally to move between dates, vertically to reorder, or drag the right edge to resize duration. The target row turns green. Hold Shift while dragging to snap movement to weeks.",
      "Drag the round right anchor to another task to create a dependency. Click a dependency line to inspect or delete it. Hover a task for dates, people and dependency navigation.",
      "Calendar & schedule controls working days, the time axis and highlighted dates; its edits apply as you make them and Undo reverts each one. How the diagram looks lives in the preview's More menu → Diagram options: the View tab's Diagram settings group links straight to it (Diagram options… opens the panel, Diagram text… the title field, Legend display… the legend checkbox; Legend labels… edits the legend text), the colour legend, today highlight, footers, resource names and the title, header, footer and caption. These are saved in the diagram; at the end of the panel, Gantt preferences… and Document settings… open the browser-wide defaults and this document's theme, time zone and file format, and closing either returns you to the link. Workload shows resource workload and capacity. In Settings (⚙) → Gantt preferences, resource over-allocation warnings can be disabled for team assignees; workload details remain available.",
      "When moving tasks controls whether downstream dated tasks move automatically. Relative PlantUML tasks follow their predecessor. Cascade changes and diagram edits are recorded as single undo operations.",
      "Plan → Reports offers Task check-in, coordinator summaries, Delivery outlook, Progress forecast, Critical path and other reports. Report scope is independent of canvas filters. What-if scenario tests draft changes before review and apply.",
      "Type [ on a new line to complete an existing task.",
    ],
    example:
      "[Build] starts 2026-09-01\n[Build] lasts 5 days\n[Build] is colored in Orange\n[Test] starts at [Build]'s end\n[Build] on {Alice:50%} {Bob:100%} lasts 5 days\ntoday is colored in #AAF",
  },
  {
    title: "WBS diagrams",
    group: "wbs",
    paragraphs: [
      "Use repeated * markers to define hierarchy, and + or - markers for right and left branches. Select a rendered node to edit its label, branch side, color and stereotype.",
      "Drag a node onto another node to move its complete subtree. Use Plan → Linked diagrams to create or connect a Gantt plan. Add WBS node creates another work package.",
    ],
  },
  {
    title: "Kanban boards",
    group: "kanban",
    paragraphs: [
      "Build a board on the picture: add columns and cards from the Insert ribbon, the context menu or the command palette, drag cards and columns to move them (with a finger, hold first), and edit the selected card or column in the side panel. Double-click or F2 renames in place. Deleting a column with cards asks first. With the AI assistant on, right-click a card, a column or the board and choose Ask AI to change this… to describe a change; you review it in board words before it is applied, and a new board can be drafted from the New document window. Copy with board look puts an @startwbs copy with the board's colours and boxes on the clipboard; other PlantUML tools draw it as a tree, without the lanes.",
      "A Kanban board is written between @startkanban and @endkanban. The * line is the title (a * alone for none), ** lines are columns and *** lines are cards. Deeper lines are sub-items. Other PlantUML tools don't know @startkanban: use Copy with board look to take the board there.",
      "End a column name with a limit, as in Doing (max 3). The problem list warns when the column has more cards; nothing is blocked. End a card with <<blocked>>, <<high>> or <<done>> to colour it, or start it with [#pink] for another colour. Write a card with more lines as ***:First line and end the last line with a semicolon.",
      "The app draws the board in lanes, with the number of cards on each column (and the limit, marked when it is exceeded). The lanes and the board look are not saved in your source. A hand-drawn board, or a picture the app can't read with certainty, is shown as a tree. Your own <style> wins over the board look, unless it is written before a !theme line.",
      "A board written the old way, as @startwbs with <<kanban>>, opens as a WBS; the problem list offers to turn it into a board.",
    ],
    example:
      "@startkanban\n* Relaunch\n** To do\n*** Write the start page <<high>>\n** Doing (max 3)\n** Done\n@endkanban",
  },
  {
    title: "Mindmap diagrams",
    group: "mindmap",
    paragraphs: [
      "Write one * root, then ** children, *** grandchildren and so on. Use ++ and -- (or left side and right side lines) to place branches on either side, and _ after the markers for a node without a box. Click a node to edit its label, colours, style class, box, side, link and icon in the inspector, or add children and siblings with Insert → Mindmap node. Drag a node above or below another to reorder it, onto the middle of one to nest it, or beside the root to move it to the other side. You can also type in the editor and the preview follows.",
      "With a node focused, the arrow keys move around the picture (Up and Down between siblings, Left and Right into a child and back out; on the left side, and in right to left maps, they follow the picture; in top to bottom maps the axes turn). Alt with an arrow moves the node itself: reorder it, move a first-level branch to the other side, or indent and outdent it. Enter selects, Enter again edits the label, F2 renames in place, Shift+Enter adds a sibling, Alt+Enter or Insert adds a child, and Delete removes the branch.",
      "Shift-click or Ctrl/⌘-click nodes to select several. The Selected elements inspector then sets a colour or a style class on all of them, removes or restores their boxes, moves first-level branches to the left or right side, copies, pastes or duplicates them with their branches (Ctrl/⌘+C, V and D), or deletes them with their branches (at least one root always stays). Each bulk action is one undo step.",
      "Type <style in the editor for a style block snippet: a plain block, a style class, a depth rule or a maximum width. Avoid a * { } rule inside a style block, because the engine reads it as a node and fails; the editor warns and offers node { } instead.",
      "A mindmap written with # headers or indented * bullets (Markdown form) stays source-only. Use the Convert to * markers quick fix on its info message, or the button in the node or Mindmap settings inspector, to switch it to the standard form.",
    ],
    example:
      "* Product launch\n** Plan\n*** Budget\n** Build\n--[#lightblue] Marketing\n-- Sales\n++_ Notes\nleft to right direction",
  },
  {
    title: "C4 diagrams",
    group: "c4",
    paragraphs: [
      "Start with New diagram → C4 diagram and pick Context, Container, Component, Dynamic or Deployment, or write the source yourself: begin with !include <C4/C4_Container> (or C4_Context, C4_Component, C4_Dynamic, C4_Deployment) and describe people, systems, containers and relationships with the C4-PlantUML macros. The library is bundled with the app, so a C4 diagram renders offline. Links to the official C4-PlantUML files on raw.githubusercontent.com work too; they are served from the bundled copy and never downloaded.",
      "You can also build a C4 diagram without typing the macros. Insert adds a person, software system, container, component, boundary, deployment node or relationship from a form (it offers the C4 include a macro needs). Click a shape to edit its label, technology, description, tags, link and sprite in the properties panel, or change its type, direction and ends. Drag from one element to another to connect them, drag the end of a selected relationship to reconnect it, drag the square handle of an element into or out of a boundary, and press F2 to rename in place. Shapes that come from a !procedure, an !include or an !if are shown and can be selected, but only the source can change them.",
      "Type a macro name and press Ctrl+Space for suggestions: Person, System, Container, Component, boundaries, Deployment_Node and Rel come with their parameters (alias, label, technology, description) as tab stops. Rel(from, to, label, techn) draws a relationship; System_Boundary, Container_Boundary and Deployment_Node take a { … } block. Use Rel_U, Rel_D, Rel_L and Rel_R to steer the layout, and LAYOUT_WITH_LEGEND() to add a legend.",
      "The outline lists the people, systems, containers, components, boundaries, deployment nodes and relationships. Selecting one highlights its line in the source. The tupadr3 icon sets (Font Awesome 5, Material, Devicons, Devicon) and the Kubernetes sprites are bundled (see Icon libraries); other sprite libraries are not available.",
    ],
    example:
      '!include <C4/C4_Container>\nPerson(user, "Customer")\nSystem_Boundary(shop, "Web shop") {\n  Container(web, "Web app", "React")\n  ContainerDb(db, "Database", "PostgreSQL")\n}\nRel(user, web, "Uses", "HTTPS")\nRel(web, db, "Reads and writes")',
  },
  {
    title: "State diagrams",
    group: "state",
    paragraphs: [
      'Start with New diagram → State diagram, or paste state diagram source: a transition with [*] on either side (for example [*] --> Idle) opens as a State diagram. Describe states with state Name, state "Long label" as Alias or implicitly through transitions, and connect them with -->; add a label after a colon, such as Idle --> Working : start.',
      "A composite state is a state with a { … } block. Use state name <<choice>>, <<fork>>, <<join>> or <<end>> for pseudo-states, and note left of Name : text to attach a note. left to right direction and hide empty description change the layout.",
      "Add states, composite states, choices, forks, joins, transitions, history ([H] and [H*]) and notes from Insert, or click a state, transition or note on the canvas and change it in the properties panel (a composite there also adds or removes concurrent regions); Diagram settings sets the direction, empty descriptions and title. Everything else stays in the source: the editor completes state names after an arrow, marks a missing } or a missing @enduml, and offers a quick fix.",
      "On the canvas, drag from a state (or from the initial [*]) to another state or to the final [*] to add a transition, drag either end of a selected transition to reconnect it, and drag the square handle of a state onto a composite to move it in, or onto empty canvas to move it out to the top level. Press F2 to rename in place (the label when the state has one, else the name, which is rewritten everywhere it is used), Delete to remove the selected state with its transitions and contents, a transition or a note, or C then Enter on another state to connect with the keyboard. Shapes the forms can't write back (fork and join bars, history, entry and exit points, anything from an !if or !procedure) answer a gesture with the reason. Rename symbol (F2 in the source) and Find references work on state names, and Shift- or Ctrl/⌘-click selects several states, transitions and notes to change their colour, copy, duplicate or delete them together.",
    ],
    example:
      "[*] --> Idle\nIdle --> Working : start\nstate Working {\n  [*] --> Running\n  Running --> Paused : pause\n  Paused --> Running : resume\n}\nWorking --> [*] : done",
  },
  {
    title: "Git repositories",
    group: "Editing",
    paragraphs: [
      "File → Open → Repository from GitHub or Repository from GitLab (GitLab once a token is set) lists the PlantUML files of a branch, optionally of one folder, in a Repository panel beside the editor. Choosing a file opens it as a tab. Move in the tree with the arrow keys, Home, End and by typing the start of a name.",
      "A changed file is marked in the panel and stays changed there when you close its tab, also after a reload. Discard change goes back to the version it started from. Refresh lists the newest commit: your changes are kept and marked when the host changed the same file, and an unchanged open file can be updated. To propose, open each changed file and use Propose change; proposing several files at once is not available yet.",
    ],
  },
  {
    title: "Includes",
    group: "Editing",
    paragraphs: [
      "!include works in every diagram, and the app resolves it on your device: <C4/…> and the well-known C4-PlantUML links read the bundled library, and <tupadr3/common> with the Font Awesome 5, Material, Devicons and Devicon icons the <kubernetes/…> sprites and the <bootstrap/bootstrap> Bootstrap Icons are bundled too; !include Name includes another diagram of the same document by name (!include_once, !include_many, !includesub Name!PART and Name!1 work as in PlantUML); in a file opened from GitHub or GitLab, !include ../common/style.puml reads that path from the same repository and branch with your own token; in a folder document it reads the file from the folder. Paths can't leave the repository or folder.",
      "The Includes list in the status bar shows each include, where it came from and whether it loaded. A problem is marked on the include line; for a missing diagram, the quick fix adds it as a new diagram. Ctrl/⌘-click an include line to open the diagram it includes. An error inside an included file names that file and line. Other URLs, !import and builtins such as %load_json stay blocked.",
    ],
  },
  {
    title: "Icon libraries",
    group: "Editing",
    paragraphs: [
      'Four icon sets from the tupadr3 plantuml-icon-font-sprites collection are bundled with the app and work offline in every diagram: Font Awesome 5 (!include <tupadr3/font-awesome-5/user>), Material Design Icons (!include <tupadr3/material/home>), Devicons (!include <tupadr3/devicons/git>, macros DEV_GIT) and Devicon (!include <tupadr3/devicons2/git>, macros DEV2_GIT). Include <tupadr3/common> first, because it defines the ENTITY macro the icons use, then one include per icon. Each icon brings a macro named after its set and the icon, such as FA5_USER(alias, "label") or MATERIAL_HOME(alias, "label"); an optional third argument sets the shape (rectangle, node, cloud …) and a fourth the colour. Type !include <tupadr3/ in the editor for suggestions: common, the four sets, then the icon names with their licence. Or use Insert → Icon… (or Insert icon… in the command palette) to search all four sets and the Kubernetes icons by name with a preview, pick one with the arrow keys and Enter, and have the includes and a macro line added in one step that Undo takes back.',
      'The Kubernetes icons are bundled as well: !include <kubernetes/k8s-sprites-unlabeled-25pct> (or -50pct, -full, and the labeled variants) defines sprites such as <$pod>, <$svc>, <$deploy>, <$ing> and <$node>, which you use inside a label, for example rectangle "<$pod>\\nOrders" as orders. !include <kubernetes/k8s-skinparam> sets the component text colour. Type !include <kubernetes/ for the file names. Insert → Icon… also lists the Kubernetes icons: picking one adds !include <kubernetes/k8s-sprites-unlabeled-25pct> (unless the diagram already includes a Kubernetes sprite file) and a line such as rectangle "<$pod>\\nPod" as pod_icon, which works in component, use case and C4 diagrams.',
      'The Bootstrap Icons (2,078 icons, version 1.13.1) are bundled too, from the PlantUML standard library\'s bootstrap set: !include <bootstrap/bootstrap> (or <bootstrap1.13.1/bootstrap>) defines one sprite per icon, named bi- and the icon name as on icons.getbootstrap.com, so <$bi-gear> and <$bi-person-fill> work inside a label, for example rectangle "<$bi-gear,scale=2>\\nSettings" as settings. The app loads only the icons your diagram names, so the include stays small. Type !include <bootstrap/ in the editor, or <$bi- inside a label, for suggestions. Insert → Icon… lists them too, adds !include <bootstrap/bootstrap> (unless it is already there) and a line such as rectangle "<$bi-gear>\\nGear" as gear_icon. 289 of the icons (gear and puzzle, for example) have outline data too long for the in-browser renderer to draw, so they are left out of Insert → Icon… and of the <$bi- suggestions; if you type one of their names yourself, the app draws a hollow square and puts a warning on the include line that names it.',
      "Only these sets are bundled. Other tupadr3 sets (Font Awesome 4 and 6, govicons, weather), the AWS, Azure, Google Cloud and Office libraries (their icon licences do not allow bundling), other standard libraries and every other location stay blocked, and nothing is downloaded: an icon that isn't in the bundle is marked on its include line. The icons are Font Awesome 5 Free (CC BY 4.0), converted to PlantUML sprites by tupadr3, Material Design Icons (Apache 2.0), Devicons and Devicon (both MIT), and the Kubernetes icons (Apache 2.0, as sprites from the PlantUML standard library; the Kubernetes logo is a trademark of The Linux Foundation), and Bootstrap Icons (MIT, by The Bootstrap Authors); the full notices are at the bottom of this dialog.",
    ],
    example:
      '!include <tupadr3/common>\n!include <tupadr3/font-awesome-5/user>\n!include <tupadr3/font-awesome-5/database>\nFA5_USER(user, "Customer")\nFA5_DATABASE(db, "Orders")\nuser --> db : reads',
  },
  {
    title: "Sequence diagrams",
    group: "sequence",
    paragraphs: [
      "Use Insert → Participant and Message to build an interaction. Message participant pickers accept existing or new names. Advanced options include lifecycle modifiers, anchors and message types.",
      "Click an item to inspect it. Drag participants sideways and timeline elements vertically to reorder them. Insert a combined fragment, activation or note for more detail.",
    ],
  },
  {
    title: "Use Case diagrams",
    group: "usecase",
    paragraphs: [
      "Use Insert for actors, use cases and relationships. Click an element to inspect it. Use the relationship tools to connect actors and capabilities; packages organize the system boundary.",
    ],
  },
  {
    title: "Class diagrams",
    group: "class",
    paragraphs: [
      "Use Insert to create entities and relationships. Click an entity or member to inspect its properties. Model attributes, operations and relationships; packages group related types.",
    ],
  },
  {
    title: "Component diagrams",
    group: "component",
    paragraphs: [
      "Use Insert to create components, interfaces and relationships. Click an element to inspect it. Model infrastructure, dependencies and boundaries; use Code for unsupported source constructs.",
    ],
  },
  {
    title: "Activity diagrams",
    group: "activity",
    paragraphs: [
      "Use Insert for actions and workflow structure. Click an item to inspect it. Model decisions, parallel work, loops, partitions and outcomes. Outline helps navigate larger workflows.",
    ],
  },
];

function shortcuts(): Shortcut[] {
  const apple = isApplePlatform();
  const mod = (key: string, shift = false) => modShortcut(key, shift, apple);
  const rows: Shortcut[] = [];
  const add = (group: Topic["group"], keys: string, action: string) => rows.push({ group, keys, action });
  for (const [key, action] of [
    ["N", "New diagram"],
    ["O", "Open…"],
    ["S", "Save"],
    ["W", "Close active tab"],
    ["1", "Code view"],
    ["2", "Split view"],
    ["3", "Diagram view"],
  ])
    add("General", mod(key!), action!);
  add("General", mod("O", true), "Diagram outline…");
  add("General", mod("P", true), "Commands / Command palette");
  add("General", "?", "Help & keyboard shortcuts (outside text fields)");
  add("General", "Shift+F10 on a tab", "Tab actions, including moving tabs left or right");
  add("General", "Arrows, Home / End", "Move between elements in a diagram (one Tab stop; Gantt has its own keys)");
  add("General", "Escape", "Close a dialog");
  add("Editing", "Esc, then Tab", "Leave the code editor (Tab alone indents)");
  add("Editing", mod("Z"), "Undo");
  add("Editing", `${mod("Z", true)} / ${mod("Y")}`, "Redo");
  add("Editing", `Shift or ${apple ? "⌘" : "Ctrl"}+click`, "Toggle diagram element selection");
  add("Editing", mod("A"), "Select all elements when a non-Gantt diagram has focus");
  add("Editing", `${mod("C")} / ${mod("V")} / ${mod("D")}`, "Copy / paste / duplicate selected diagram elements");
  add("Editing", mod("."), "Open source fix suggestions in the editor");
  add("Editing", mod("M", true), "Explain error: current or next source error");
  add("Editing", "F8 / Shift+F8", "Next error / Previous error in source");
  add("Editing", "F2", "Rename symbol under the code cursor");
  for (const [key, action] of [
    ["T", "Add task…"],
    ["M", "Add milestone…"],
    ["D", "Add divider…"],
  ])
    add("gantt", optionShortcut(key!), action!);
  add("gantt", "↑ / ↓", "Move between diagram tasks");
  add("gantt", "Enter / Space", "Select focused task");
  add("gantt", `${apple ? "⌥" : "Alt+"}← / →`, "Move focused task one day");
  add("gantt", `${apple ? "⇧⌥" : "Alt+Shift+"}← / →`, "Resize focused task one day");
  add("gantt", "Ctrl+↑ / ↓", "Reorder focused task (Control on every platform)");
  add("gantt", "Shift while dragging", "Snap movement to weeks");
  add("wbs", optionShortcut("N"), "Add WBS node…");
  add("kanban", optionShortcut("N"), "Add card…");
  add("kanban", "Arrow keys", "Move between cards and columns, following the picture");
  add("kanban", `${apple ? "⌥" : "Alt+"}arrow keys`, "Move the focused card or column");
  add("kanban", "Enter / Enter again", "Select the focused item / rename it");
  add("kanban", "F2", "Rename the focused item in place");
  add("kanban", `${apple ? "⌥" : "Alt+"}Enter or Insert`, "Add a card to the focused column");
  add("kanban", "Delete or Backspace", "Delete the focused card or column");
  add("kanban", "Shift+F10", "Open the menu of the focused item");
  add("kanban", "Escape", "Cancel a drag");
  add("mindmap", optionShortcut("N"), "Add mindmap node…");
  add("mindmap", "Arrow keys", "Move between nodes, following the picture");
  add("mindmap", `${apple ? "⌥" : "Alt+"}arrow keys`, "Move the focused node: reorder, change side, indent, outdent");
  add("mindmap", "Enter / Enter again", "Select the focused node / edit its label");
  add("mindmap", "F2", "Rename the focused node in place");
  add("mindmap", "Shift+Enter", "Add a sibling after the focused node");
  add("mindmap", `${apple ? "⌥" : "Alt+"}Enter or Insert`, "Add a child to the focused node");
  add("mindmap", "Delete", "Delete the focused node and its branch");
  add("mindmap", `${apple ? "⌘" : "Ctrl+"}Enter`, "Toggle the focused node in the selection");
  add("c4", "F2", "Rename the focused C4 shape in place");
  add("c4", "C, then Enter on another element", "Connect the focused C4 element to another with the keyboard");
  add("c4", "Delete", "Delete the focused C4 shape");
  add("state", "F2", "Rename the focused state in place");
  add("state", "C, then Enter on another state", "Connect the focused state to another with the keyboard");
  add("state", "Delete or Backspace", "Delete the focused state, transition or note");
  add("state", "Drag from a state", "Drag onto another state or [*] to add a transition");
  add("state", "Drag a transition end", "Reconnect the selected transition to another state");
  add("state", "Drag the square handle", "Move a state into a composite, or out onto empty canvas");
  add("state", "Escape", "Cancel a drag or a keyboard connection in progress");
  add("state", "Enter or Space", "Select the focused state, or finish a keyboard connection on it");
  add("state", `${apple ? "⌘" : "Ctrl+"}click`, "Toggle a state, transition or note in the selection");
  add("sequence", optionShortcut("P"), "Add participant…");
  add("sequence", optionShortcut("M"), "Add message…");
  return rows;
}

// Search accepts both native glyphs and familiar typed modifier names.
function searchable(text: string) {
  return text
    .toLowerCase()
    .replace(/⌘|command|cmd|control|ctrl|mod/g, "ctrl")
    .replace(/⌥|option|alt/g, "alt")
    .replace(/⇧/g, "shift")
    .replace(/…/g, "")
    .replace(/[+\s]+/g, "")
    .replace(/shiftctrl/g, "ctrlshift")
    .replace(/shiftalt/g, "altshift");
}

export function HelpDialog({ onClose, kind = "gantt" }: { onClose(): void; kind?: DiagramKind }) {
  const app = appIdentity(window.location.href);
  const dialog = useRef<HTMLElement>(null);
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState("current");
  useDialogFocus(dialog, onClose);
  const matches = (text: string) => searchable(text).includes(searchable(query.trim()));
  const inScope = (group: Topic["group"]) =>
    scope === "all" || group === kind || group === "General" || group === "Editing";
  const groups: Topic["group"][] = [kind, "General", "Editing", ...HELP_KIND_ORDER.filter((name) => name !== kind)];
  const sections = topics.filter(
    (topic) => inScope(topic.group) && matches([topic.title, ...topic.paragraphs, topic.example ?? ""].join(" ")),
  );
  const videos = trainingVideos.filter((video) => inScope(video.group) && matches(video.searchText));
  const rows = shortcuts().filter(
    (row) => inScope(row.group) && matches(`${groupName(row.group)} Keyboard shortcuts ${row.keys} ${row.action}`),
  );
  return (
    <div
      className="modal-backdrop help-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        ref={dialog}
        tabIndex={-1}
        className="help-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="help-title"
      >
        <header>
          <div>
            <h2 id="help-title">PlantUML Ultimate Help</h2>
            <p>Keyboard, diagram interaction, and PlantUML editing reference</p>
            <p>
              <a href="/guide/" target="_blank" rel="noopener noreferrer">
                Getting started and diagram examples (opens in a new tab)
              </a>
              {" · "}
              <a href="/training/" target="_blank" rel="noopener noreferrer">
                Video course and practice files (opens in a new tab)
              </a>
            </p>
          </div>
          <button onClick={onClose} aria-label="Close Help">
            ×
          </button>
        </header>
        <details className="help-about">
          <summary>About this app</summary>
          <dl>
            <dt>Address</dt>
            <dd>{app.address}</dd>
            <dt>Environment</dt>
            <dd>{app.environment}</dd>
            <dt>Version</dt>
            <dd>{app.version}</dd>
          </dl>
        </details>
        <details className="help-about help-credits">
          <summary>Credits and licences</summary>
          <p>Bundled with the app and run on your device; nothing here is fetched while you work.</p>
          <ul>
            {thirdPartyCredits.credits.map((credit) => (
              <li key={credit.id}>
                <a href={credit.url} target="_blank" rel="noopener noreferrer">
                  {credit.name}
                </a>{" "}
                ({credit.licence}): {credit.use}
              </li>
            ))}
          </ul>
          <p>
            <a href="/third-party-notices.txt" target="_blank" rel="noopener noreferrer">
              Full notices and licence texts (opens in a new tab)
            </a>
          </p>
        </details>
        <div className="help-search">
          <label>
            Search Help
            <input
              data-dialog-autofocus
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Action, shortcut, or topic"
            />
          </label>
          <label>
            Show help for
            <select value={scope} onChange={(event) => setScope(event.target.value)}>
              <option value="current">{DIAGRAM_CAPABILITIES[kind].label} + General + Editing</option>
              <option value="all">All diagrams</option>
            </select>
          </label>
          <button
            onClick={() => {
              setQuery("");
              setScope("all");
            }}
          >
            All shortcuts & gestures
          </button>
          <p role="status">
            {sections.length} topics · {rows.length} shortcuts · {videos.length} videos
          </p>
        </div>
        <div className="help-content">
          {!sections.length && !rows.length && !videos.length && (
            <p>No matching help. Try another action or shortcut, or choose All diagrams.</p>
          )}
          {groups.map((group) => {
            const groupTopics = sections.filter((topic) => topic.group === group);
            const groupRows = rows.filter((row) => row.group === group);
            const groupVideos = videos.filter((video) => video.group === group);
            if (!groupTopics.length && !groupRows.length && !groupVideos.length) return null;
            return (
              <section key={group} aria-label={`${groupName(group)} help`}>
                <h3>
                  {groupName(group)}
                  {group === kind ? " · Current diagram" : ""}
                </h3>
                {groupTopics.map((topic) => {
                  const body = (
                    <>
                      {topic.paragraphs
                        .filter((paragraph) => !query.trim() || matches(topic.title) || matches(paragraph))
                        .map((paragraph) => (
                          <p key={paragraph}>{paragraph}</p>
                        ))}
                      {topic.example && (!query.trim() || matches(topic.title) || matches(topic.example)) && (
                        <pre>{topic.example}</pre>
                      )}
                    </>
                  );
                  return topic.collapsible ? (
                    <details key={topic.title} open={query.trim() ? true : undefined}>
                      <summary>{topic.title}</summary>
                      {body}
                    </details>
                  ) : (
                    <div key={topic.title}>
                      <h4>{topic.title}</h4>
                      {body}
                    </div>
                  );
                })}
                {groupVideos.length > 0 && (
                  <details className="help-videos" open={query.trim() ? true : undefined}>
                    <summary>Video tutorials ({groupVideos.length})</summary>
                    <p>Watch on YouTube in a new tab. Videos are unlisted review copies.</p>
                    <ul>
                      {groupVideos.map((video) => (
                        <li key={video.id}>
                          <a href={video.url} target="_blank" rel="noopener noreferrer">
                            {video.label} · {video.title}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                {groupRows.length > 0 && (
                  <>
                    <h4>Keyboard shortcuts</h4>
                    <div className="shortcut-grid">
                      {groupRows.map((row) => (
                        <div key={row.action}>
                          <kbd>{row.keys}</kbd>
                          <span>{row.action}</span>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </section>
            );
          })}
        </div>
        <footer>
          <span>PlantUML Ultimate · Local-first browser editor</span>
          <button className="primary" onClick={onClose}>
            Done
          </button>
        </footer>
      </section>
    </div>
  );
}
