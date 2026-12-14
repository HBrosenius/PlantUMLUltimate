# Semantic review

PlantUML Ultimate can review a saved document version against the current working copy from
**File → Version history**. Sequence, Gantt, C4, State, Component, Class, Use Case, Activity, Mindmap and WBS diagrams receive a conservative semantic change list, and the dialog (and the project change review) opens on it rather than on the Source diff; `hasSemanticReview(kind)` in `packages/review-core` is the one answer to "does this kind have groups". Use Case review (`packages/review-core/src/usecase-review.ts`) matches actors and use cases by name (or alias, or label when only the alias changed, or as a rename when the relationships are unchanged), relationships by their two ends and packages and rectangles like elements, and describes added, removed, relabelled, restyled (stereotype, colour, business) and moved elements, added, removed, reconnected or changed relationships (type, label, line style, colour), packages and notes. Activity review (`packages/review-core/src/activity-review.ts`) aligns the steps of the flow, since an activity diagram has no names to match by, and describes added, removed or changed actions, decisions with their branches and end (if, elseif, else, switch), forks and splits, loops (while and repeat), partitions, swimlanes, notes and arrows, naming the branch, loop or partition an action sits in. Both share `review-hunk.ts`; title, skinparam and other lines they do not read stay one "Unclassified source change", and sources that do not parse, include other files or are mostly preprocessor code get the line review. Class review (`packages/review-core/src/class-review.ts`) matches entities by name (or alias, or label when only the alias changed), recognises an entity whose members are unchanged as a rename when exactly one candidate exists on each side, matches members inside their entity and relations by their two ends (`A <|-- B` and `B --|> A` are the same relation), and packages like entities. A group is an added or removed entity with its body, a rename, a changed kind (class to interface, abstract or enum), stereotype, generic or colour, an added, removed, renamed or changed member (visibility, type, parameters, static, abstract), an added, removed, reconnected or changed relation (type, direction, label, multiplicities, colour, line style), a package added, removed, renamed, retyped or moved, an entity moved into or out of a package, or a note added, removed or edited. Reordering classes or members is reported as a reorder, not as an add and a remove. A change that spans several separate source regions (a rename and the relations that mention it, a package opened and closed) is shown as probable parts that apply together. Titles, skinparam, hide and other lines stay one "Unclassified source change"; sources that do not parse, include other files or are mostly preprocessor code get the line review. Component review (`packages/review-core/src/component-review.ts`) runs the Class review with component wording: the editor reads `component`, `node`, `database`, `queue`, `cloud`, `artifact`, `folder`, `rectangle`, `interface` and `package` declarations with the class parser, and PlantUML's shorthands `[Name]`, `[Name] as N` and `() Name` are first rewritten to the keyword forms, one line to one line, so the groups still point at the real source lines and Apply selected writes back exactly the chosen lines (text inside notes, legends and block titles is never rewritten). Connections are named "connection" (`-->`, `-(0-`, `--(`) or "dependency" (`..>`); the one-line title, caption, header, footer, `skinparam NAME VALUE`, `hide`, `show` and the layout direction are settings groups (Component only; the Class review keeps them unclassified). Block forms (`title` ... `end title`, `legend`, `skinparam x {`), a shorthand end next to a multiplicity and unknown lines stay one "Unclassified source change". Ports (`portin`, `portout`) inside a component body are read as members of that component. `component-review.test.ts` pins every form as a table (all of the shorthands, grouping, notes and settings were "Unclassified source change" before). Mindmap and WBS share one tree review (`packages/review-core/src/tree-review.ts`): nodes are matched top-down by label under matched parents, so reordering siblings or editing one node does not disturb the rest, and a group is an added or removed node with its subtree, a rename, a text edit of a multiline node, a restyle (colour, text colour, stereotype, link, icon, alias, boxless), a move (new parent or side) or a reorder of siblings. Lines that are not nodes (styles, titles, directions, preprocessor lines) stay one "Unclassified source change"; sources with mostly preprocessor code get the line review. The CLI's `review` command reports the same groups for Mindmap and WBS files.
The source and rendered comparisons remain available as fallbacks.

Use **Import comparison…** to review a local `.puml` or `.plantuml` file without opening it over the
working document. When no checkpoint exists, the imported file is compared with the current working
copy. The import remains in memory only, is limited to 5 MB, and must contain the same recognized
diagram type as the working document. No editor content changes until confirmed groups are applied.

Use **Import base…** as well to compare two local files explicitly. Applying a selection is disabled
when the imported base differs from the working copy, preventing an unrelated document from being
partially replaced. Patch and report export remain available for these read-only comparisons.

## Supported first slice

The review layer classifies these Sequence changes when their identity is unambiguous:

- participant label changes with an unchanged alias;
- participant property changes with an unchanged label;
- message changes with unchanged endpoints;
- added participant declarations and messages; and
- removed messages.

Adjacent participant and message modifications are confirmed as one compound transaction only when
every participant retains a stable alias or label and every message retains its endpoints. If any
identity is ambiguous, the whole contiguous edit remains unclassified and cannot be partially applied.

Gantt review recognizes task duration, explicit start-date, property, addition, and
stable-alias rename changes. It also recognizes dependency additions, removals, and modifications.
When creating a dependency replaces an explicit task start elsewhere in the source, both regions are
grouped into one atomic dependency transaction if no unrelated change lies between them.

Each contiguous source change is one transaction. Confirmed transactions can be selected
independently and applied to the saved version. Application uses the normal source validation
and undo history, and first records a durable recovery checkpoint.

Use **Show in source** on any semantic group to reveal and highlight its exact base and proposed
lines. **Previous group** and **Next group** navigate between complete transactions, including
probable and unclassified changes that cannot be applied selectively.

Use **Show in diagram** to render both versions and highlight the recognized participant, message,
task, or dependency on the side where it exists. Added and removed objects therefore appear on only
one side. When rendered geometry cannot be matched conservatively, the exact source lines remain
the fallback. Diagram highlighting preserves each pane's zoom and scroll controls.

In **Rendered** view, use the mouse wheel over either diagram to zoom around the pointer. Each pane
keeps an independent zoom level; select its percentage button to reset it to 100%. Middle-button
dragging pans a zoomed diagram.

Possible renames without a stable identity are labelled **Probable**; a single whole rename can still be selected (see "One rename policy"), other Probable groups cannot.
Ambiguous edits, unsupported syntax, and changes to other diagram types are labelled
**Unclassified source change**. They remain visible in the source comparison and are not
eligible for partial semantic acceptance. The UI never infers that an alias change is a rename.

## C4 diagrams

C4 diagrams are compared by alias, not by line. Both sources are read with `parseC4`, and every difference is a change that knows which source lines it touches; each contiguous source change then takes the title of the changes in it.

- **Elements, boundaries and deployment nodes:** added, removed, and changed (label, technology or type, description, macro such as `Container` to `ContainerDb`, tags, link, sprite, moved into or out of a boundary).
- **Renamed aliases** are shown as ``Rename `api` → `orders_api` ``, with the references that followed. An alias counts as renamed only when the pairing is unique and either the macro and label are unchanged and no relationship contradicts it, or every relationship of the old alias reappears unchanged on the new one. Otherwise the review shows a removal and an addition.
- **Relationships** are matched by their two ends (read through the renames), then by label within a pair, never by position. They are reported as added, removed, re-pointed (one end changed, same label, unique candidate), reversed, direction changed (`Rel` to `Rel_R`), macro changed (`Rel` to `BiRel`), or label, technology, description, tags, link or sprite changed.
- **Layout and legend** macros, layout hints (`Lay_R`), tag styles and C4 `!include` lines.

A change that spans several source regions (a rename, a move into a boundary) is shown once per region, as `(part 1)`, `(part 2)`, and is **Probable**: it cannot be selected part by part, only applied with the whole change. The same applies to changes inside `!if`, procedures and loops, since whether they are drawn depends on the preprocessor. Anything else in the changed lines (a title, a skinparam, a directive) is an unclassified source change. When either side has no C4 elements or relationships, the review is the line review.

## Exports

- **Export selected patch** writes a standard whole-file unified patch for the selected groups.
- **Export review report** writes a standalone local HTML summary with the complete proposed
  source patch.

Neither export uploads source or requires an account. The original PlantUML remains
authoritative.

## Reliability boundaries

Large changed regions use a bounded coarse line diff instead of allocating an unbounded
quadratic comparison matrix. If semantic parsing is unavailable or exceeds parser limits, the
review falls back to an unclassified raw-source change. Rendered comparison SVG is sanitized at
the insertion boundary, and a timed-out renderer frame is recreated before later work proceeds.

## One rename policy

An element renamed by changing its name in place is reported as a rename, not as a removal plus an addition, on every kind that names its elements.

- **In place** means the element keeps its kind, its parent (package, boundary, parent node), its position among the matched elements and everything else the kind compares (members, relationships).
- **Probable** when only the name changed and nothing else ties old and new. The title reads "Possible ... rename" (State, Class, Use Case, Component and Activity partitions: "Possible rename of state `A` → `B`"; Mindmap and WBS: `Possible rename: "A" → "B"`).
- **Confirmed** when a stable alias or id, or an unchanged label under a changed alias, ties old and new, or when the element keeps members or relationships only it can have (Class and Use Case, which keep "Rename ..." and Confirmed). A C4 label change under a stable alias stays "Change person `x`: label"; an alias change is never inferred as a rename.
- Removal plus addition stays for genuine removals and additions: another kind, another parent, another position, or more than one candidate on either side (two names changed at once are not guessed).
- Activity steps are text, not names: a changed step is "Change action", while partitions and swimlanes are renamed.

**Selecting.** A Probable rename can be ticked and applied like a Confirmed group, because old and new element are both identified. `isSelectableGroup(group)` in `packages/review-core/src/semantic-review.ts` is the one answer (Version history, the review panel and "Show all in diagram" use it): a Confirmed group with a target, or a Probable group whose `rename` flag is set and that has targets on both sides. The flag is set only when the group is exactly one whole, unscoped rename. A rename split over several source regions ("part 1", "part 2"), one inside `!if` or a procedure, an ambiguous "Possible task rename or replacement", and unclassified changes stay unselectable.

Class, Use Case and Component share `pairInPlace` in `packages/review-core/src/review-hunk.ts` for the positional case. `rename-policy.test.ts` renames one element on all ten kinds and asserts a rename (or, for C4, the label change on its stable alias) is reported, with the expected confidence, selectable, and that applying it alone gives the new source; a kind that drifts back to remove plus add fails there.
