# Kanban boards: plan

Status: steps 1, 2 and 3 are complete (December 2026). Step 3 is the [board layout](#11-board-layout), the [change review](#13-step-3-notes-change-review), the [Mermaid import](#14-step-3-notes-mermaid-import) and the [AI edits](#15-step-3-notes-ai-edits). The owner approved the three recommendations in [section 8](#8-decisions-needed). See also the [step 1 notes](#9-step-1-notes) and [step 2 notes](#10-step-2-notes).

**Changed since (23 December 2026):** the owner reversed decision 1 of section 8. A board is now written between `@startkanban` and `@endkanban`, so boards and WBS diagrams can be told apart. See [section 12](#12-boards-have-their-own-start-line). The sections before it describe the first design; the drawing in [section 11](#11-board-layout) still applies.

## 1. The idea

PlantUML has no Kanban diagram. But its **work breakdown structure (WBS)** already draws columns side by side with items stacked below them. So a board can be a normal WBS diagram with a mark on its first line:

```text
@startwbs
* Website relaunch <<kanban>>
** To do
*** Write the start page
*** Choose photos <<high>>
** Doing (max 3)
***:Build the page
Kim, due 30 December; <<blocked>>
*** Set up hosting
** Review
** Done
*** Pick a name
@endwbs
```

**There is no new syntax.** The app recognises `<<kanban>>`, gives the drawing a board look and offers board tools. The words in this picture are drawn by the PlantUML engine in the app, with the look added; the app then [places them as a board](#11-board-layout):

![The board as the app would draw it](kanban-board-in-app.png)

Other PlantUML tools draw the same file as an ordinary tree. Nothing is lost and there is no error:

![The same file without the board look](kanban-board-elsewhere.png)

### Why not `@startkanban`?

| Option                                  | For                                                                     | Against                                                                                                                                                            |
| --------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **WBS with `<<kanban>>`** (recommended) | Valid PlantUML everywhere. Uses the engine, parser and edits that exist | The engine draws a tree, so the app has to [lay the picture out](#11-board-layout). The file says `wbs`                                                            |
| **Own `@startkanban`**                  | Reads best. Full freedom over the drawing                               | Every other PlantUML tool shows an error. PlantUML may add its own `@startkanban` later with other rules                                                           |
| **PlantUML's `@startboard`**            | Exists in the source code of the Java version                           | The engine in the app answers "not recognized", and it isn't in the list on plantuml.com. Lines with `+` are stages of an activity, so it is closer to a story map |
| **Boxes in a component diagram**        | Valid PlantUML                                                          | Needs a hidden arrow between all cards to stack them, which is hard to write by hand                                                                               |

## 2. Syntax

| You write                                    | It means                                                                                    |
| -------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `* Title <<kanban>>`                         | The board and its title. One per diagram                                                    |
| `** Column`                                  | A column, left to right                                                                     |
| `** Column (max 3)`                          | A column with a limit. It is ordinary text, so it shows in every tool                       |
| `*** Card`                                   | A card, top to bottom                                                                       |
| `***:Card` … `more text;`                    | A card with more lines, for a person, a date or a note. The app doesn't interpret that text |
| `<<blocked>>`, `<<high>>` or `<<done>>` last | A label that colours the card. The label text itself isn't drawn                            |
| `***[#pink] Card`                            | Any other colour                                                                            |
| `**** Text`                                  | A sub-item. It is drawn inside its card and moves with it, but has no board tools           |

Everything else that WBS allows (`<style>`, `!theme`, links, comments, `title`) stays as written. A `<style>` of the person's own is applied after the board look and wins.

## 3. What you can do in the app

- **Create:** "Kanban" in the New document window, with a small example.
- **Add:** a column or a card.
- **Move:** drag a card within a column or to another column, and drag a column sideways. The same moves work with the keyboard.
- **Edit:** the text, label and colour of a card, and the name and limit of a column, in the side panel. Double-click to rename. F2 renames in place.
- **Delete:** a card, or a column. Deleting a column with cards asks first.
- **Limit warning:** "Doing has 4 cards, but the limit is 3", as a warning in the problem list. Nothing is blocked.
- **Copy with board look:** copies the source with the style block included, for tools where the board should look the same.
- Undo, history, export, sharing and collaboration work as for other diagrams.

**Left out to keep it simple:** swimlanes, separate fields for people and dates, filters, card numbers, automatic rules, and links to Gantt or Jira. A shared board with many users is a job for a real board tool.

## 4. How it is built

- **A new kind, `kanban`,** following [How to add a diagram kind](adding-a-diagram-kind.md). It is a kind of its own and not a WBS setting, so that menus, panel and texts can speak about columns and cards.
- **Recognition:** `@startwbs` whose first node carries `<<kanban>>`. This must be tested before the plain WBS rule. Removing the mark makes it a WBS diagram again, with nothing else changed. Existing WBS files don't have the mark and are not affected.
- **Parser:** `packages/diagram-kanban` is a thin layer on `parseWbs` and `packages/diagram-tree`. It turns levels 2 and 3 into columns and cards. Inserting, updating, moving and deleting use the tree operations that WBS already uses, so there is little new edit code.
- **Drawing:** `planForPlantUmlRenderer` (`apps/web/src/render/plantuml-source.ts`) adds the board style after `@startwbs`, or after the last `!theme` above the first node. The app and the headless renderer behind the command line reports both use this function. The style must come before the first node; at the end of the file the engine ignores it. Line numbers in errors are mapped back, as for includes. The saved file doesn't contain the style.
- **Selecting and dragging:** a small preview of its own that reuses the hit areas in `apps/web/src/tree-preview/`. `WbsDiagramPreview.tsx` has 864 lines, much of it for left and right sides, nesting and arrows, which a board doesn't need.
- **All on demand.** Only the row in the kind table and the descriptor go in the main bundle, which has about 1 KiB left. `App.tsx` is at its size limit.

## 5. Steps

| Step                     | Contents                                                                                                                      | Size | Done when                                                                                           |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------- | ---- | --------------------------------------------------------------------------------------------------- |
| **1. See a board**       | The kind, recognition, board look, New document example, problem list with the limit warning, source editing                  | M    | The example above opens, draws as a board and survives save, reload and export. No WBS test changes |
| **2. Work with a board** | Add, edit, delete, drag and keyboard moves, side panel, outline, "Copy with board look", help text                            | M–L  | A board can be created and used without touching the source, in Chromium, Firefox and WebKit        |
| **3. Extras, if wanted** | Change review in words ("Card moved from Doing to Done"), AI edits, import of Mermaid `kanban` with its people and priorities | M    | Each part can be a pull request of its own                                                          |

Step 1 is useful alone for people who write the source. Steps 1 and 2 together are the first real version. A change review describes boards in board words, Mermaid `kanban` boards can be imported and the AI assistant can change and draft boards.

## 6. Risks

| Risk                                                      | How it is handled                                                                                                                 |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| **An older copy of the app opens a project with a board** | The older version doesn't know the kind and refuses the project file. A `.puml` file opens as WBS. State this in the release note |
| **The mark is removed by hand**                           | The diagram becomes a WBS. No text is lost, and putting the mark back restores the board                                          |
| **Themes and dark mode**                                  | The look was tried with one theme and works. Fixed colours need a dark variant, or text can become unreadable                     |
| **A very long word**                                      | The card grows wider than the others. Seen in the trial and accepted                                                              |
| **Wide boards**                                           | Six columns with 12 cards each are about 1,700 pixels wide. Fit and zoom work as for other diagrams                               |
| **The bundle limit**                                      | Measured in step 1. Something must move out if it doesn't fit                                                                     |

## 7. What was tried

The engine in the app drew: the board above, six columns with 72 cards, empty columns, long and multi-line cards, labels, colours, links, sub-items, one theme, and the person's own style on top. `@startkanban` and `@startboard` were refused. The app's present WBS code read the example without problems, and its move function put "Build the page" under Done with its second line and label intact. A board without a first `*` line is an error in PlantUML too, so the app must always write one.

## 8. Decisions needed

1. **WBS with `<<kanban>>`, or `@startkanban`?** _Recommended: WBS._ It is the only option where the file works in every PlantUML tool.
2. **Where is the look kept?** _Recommended: added by the app when it draws,_ so the source stays short. The alternative is to write the 30 style lines into every file, so it looks like a board everywhere. "Copy with board look" covers that need.
3. **First version:** _Recommended: steps 1 and 2._

## 9. Step 1 notes

**Decided while building**

- **Recognition.** The first node of an `@startwbs` source must be a single `*`, `+` or `-` line (a colour, `_`, an alias or the `*:two lines;` form are fine) and end with `<<kanban>>`, after a space; the title may be empty. Letter case doesn't matter. Comments, `title`, `<style>`, `!theme`, skinparam and procedure blocks before it are skipped. The mark anywhere else means nothing.
- **Switching.** Adding or removing the mark while editing turns the open tab into a board or back. A WBS that a Gantt chart is linked to stays WBS. A saved WBS that already had the mark stays WBS until its source changes.
- **Limits.** `(max N)` must be last and N a whole number. `(max 0)` allows no cards. A huge number is never exceeded. `(max x)`, `(max -1)` or `(max 2.5)` stay part of the name and give an information note.
- **A text that is never closed.** A `:...;` text with no closing `;` takes every line up to the end of the board, columns included. It is an error on the line that opens it, the board tools stop until it is closed, and a quick fix closes it before the next column or card.
- **Themes.** The board look is added after `@startwbs`, or after the last `!theme` above the first node, so a theme does not override it. A `<style>` of your own wins when it comes after the theme; written before a `!theme`, the board look wins.
- **Preview.** The plain picture with zoom, fit and pan. No selecting, side panel, outline or symbol rename.
- **Change review** (board words since step 3, see section 13). A rule limited to `wbs` in a CLI rules file does not apply to boards.

**Known gaps**

- A `!theme` below the first node still overrides the board look.
- Arrows between aliases (`a -> b`) are not drawn on a board.
- The engine's error picture lists the added style lines. Its line numbers are the person's own.

**Left for step 2:** board tools, side panel, outline, keyboard moves, "Copy with board look", symbol rename.

## 10. Step 2 notes

**Decided while building**

- **Selection** is the WBS one: a board is a WBS, so the ids are WBS node ids. The kind wiring has a new `tree` slot for this.
- **Rename** is a double-click, F2, the context menu, or Enter on the selected item. A card of several lines opens the side panel with the cursor in its text. The first click opens the panel, which can move the picture, so the board remembers that press: a second one within half a second and a few pixels renames that item, whatever is under the pointer then.
- **Keyboard.** One Tab stop; arrows move focus, Enter selects, Alt+arrows move (also Alt+Left and Right, as on a mindmap). Alt+N adds a card.
- **Touch.** Hold a card for a third of a second, then drag. A swipe scrolls the board. Releasing without moving selects.
- **Finding items in the picture.** The engine writes no source positions. A [laid-out](#11-board-layout) picture names the node of every element; in a picture that was not laid out, boxes are matched in drawing order. When two readings are possible, the item is left out: it can't be pressed or dragged, but it can be edited in the source. Columns can be dragged only when all of them were found.
- **Edits** are read back and compared before they are written; one that would change anything else is refused.
  - Card text: not empty; only the last line may end with `;`; a line can't start with `@start` or `@end`; a text that would read as a label (`<<x>>`) is refused. A card that is only a label stays one.
  - Column names are one line. A name ending in `(max 3)` sets the limit of a column that has none; with a limit it stays part of the name.
  - Labels can't contain `<` or `>`. Colours are a name or a hex value.
  - Boards with Markdown markers or a second first-level line are edited in the source only.
  - A moved card takes the marker of its new column. A column moved past the left-side (`--`) columns changes side.
- **Deleting** a column with cards asks first. A card is deleted at once (with its sub-items); Undo brings it back.
- **Copy with board look** and the drawing use one function. A source that already has the look is not given it twice.
- **None:** symbol rename, multi-select and bulk actions. The outline lists columns and cards.

**Known gaps**

- Sub-items are edited in the source. They move and are deleted with their card. Pressing one selects its card.
- In a hand-drawn board (`!option handwritten true` or `skinparam handwritten true`) the engine draws the boxes as polygons, which are not read, so nothing can be pressed. The `skinparam` form also draws the engine's own warning line.
- While the picture is redrawn after a move, only the move keys work (Alt+arrows, each press one more step and one undo step). Other keys and clicks on the board wait for the picture.
- A very large board (above about 2,000 nodes) whose picture doesn't agree item for item, and whose texts repeat, has nothing that can be pressed, so that the tab never freezes. The source can't be longer than 100,000 characters in any case.
- While dragging on a board with thousands of cards, the boxes are measured at every pointer move and it can feel slow.
- A double-click that turns into a drag does nothing.
- Touch dragging was tested with made-up pointer events, not on a phone.

## 11. Board layout

The engine draws a board as a WBS tree: each card half a column to the right of its heading, uneven gaps and no lanes. The app therefore takes the engine's finished SVG and places it as a board. The source and the file format are unchanged.

**What is drawn**

- Lanes side by side, all as wide and as tall as the largest needs, with equal gaps. An empty column has a lane too.
- The heading at the top of its lane, with the number of cards. With a limit it reads "2 / 3", and over the limit "4 / 3 over" in a marked pill. The raw "(max 3)" is left out.
- Cards as wide as their lane. A very long word widens every lane. Sub-items are boxes inside their card, indented by level.
- "Blocked", "High" or "Done" written on a card with that label, so the colour is not the only sign.
- The board title above the first lane. Without a title there is no empty row.
- The person's `title`, `header`, `footer`, `legend` and `caption` keep their alignment, above or below the lanes.
- Words, rich text, icons, tables, links, fonts and colours are the engine's own, so a `<style>` of the person's still applies. Connecting lines of the tree are removed.

**How it works**

- `apps/web/src/features/kanban/board-layout.ts`: every element is given to one card, column, the title or the surroundings, in the engine's drawing order, checked against the words (`board-svg.ts`) and the shape of the tree. Elements are moved by rewriting their coordinates (`board-shapes.ts`); no transforms are added.
- `apps/web/src/render/kanban-picture.ts` is the one step between the engine and everything that shows a picture. The app's renderer (preview, exports, copy image, thumbnails, change review pictures) and the headless renderer of the command line reports both use it. It runs on the sanitiser's output, and its result is sanitised again, because the engine's own SVG is not well-formed XML.
- The layout code is loaded only for boards, before the engine's answer arrives, so the tree is never shown first.
- Lanes and items carry `data-kanban-lane`, `data-kanban-node` and `data-kanban-box`; selecting and dragging read them, and a card can be dropped anywhere in a lane.
- Measured in Chromium: about 10 ms for 72 cards and 60 ms for 400 cards, plus 25 ms and 125 ms to sanitise the result.

**When the engine's picture is kept**

Nothing is dropped or guessed. The tree is shown as the engine drew it when the board has no columns, when it is hand-drawn (`handwritten`), when it has a `mainframe` or arrows that can be seen, when the elements don't agree with the source (for example a multi-line card that the engine and the app end at different places, or cards from an `!include`), and for shapes the layout does not know.

**Known gaps**

- **Copy with board look** gives the colours and boxes only. Other PlantUML tools draw a tree without lanes, and so does this app: the copy is a WBS until it is turned into a board.
- A card's words still wrap at 170 pixels in a lane that a long word has widened.
- The width of text is not known without measuring, so the place of the count beside a long column name, and of a wide `header` or `title`, rests on an estimate.
- In Stage mode's dark colours, cards without a label are darker than their lane.

The example pictures for the unit tests are in `tests/fixtures/kanban-svg/`; `node scripts/render-kanban-fixtures.mjs` draws them again after a change of the engine or the board look.

## 12. Boards have their own start line

The owner chose a clean switch from `@startwbs` with `<<kanban>>` to `@startkanban` ... `@endkanban`. The node lines are the same, and the title line needs no mark.

- **Recognition.** The first `@startwbs` or `@startkanban` line decides. Switching one for the other turns the open tab into a board or back; a WBS that a Gantt chart is linked to stays WBS.
- **Drawing.** PlantUML does not know `@startkanban`, so the renderer gives it `@startwbs` with the board look, line for line. An external renderer link gets `@startwbs` too.
- **No title** is written as a plain `*` line. The engine needs something after the marker, so the renderer and "Copy with board look" give that line `<<kanban>>`, which is drawn as an empty box.
- **Copy with board look** writes `@startwbs` with `<<kanban>>` on the title line and the style.
- **Old boards** are WBS diagrams. The problem list offers "Turn into a Kanban board", which also removes an exact copy of the board look. Nothing is converted unasked. Stored sessions, project files and starters that say Kanban over such a source open as WBS.
- **Given up:** a board file is no longer valid input for other PlantUML tools, the reason section 1 gave for the first design.

## 13. Step 3 notes: change review

`packages/review-core/src/kanban-review.ts` (with `kanban-match.ts` and `kanban-names.ts`) describes cards, columns, limits, labels, colours, sub-items and the title: `Card "Build the page" moved from Doing to Done`, `Column "Doing": limit changed from 3 to 5`, `Sub-item "Add TLS" added to card "Set up hosting"`. It is used when the diagram's kind is Kanban, and when one side is `@startkanban` and the other `@startwbs`. A review of two WBS sources is unchanged.

**Conversion.** Changing `@startwbs` to `@startkanban` (the offer "Turn into a Kanban board" does it) reads as `Converted to a Kanban board`: one change that covers the start and end lines, the `<<kanban>>` mark and the board look that was written into the file. The cards are matched as usual, so only real edits are listed beside it. The way back reads `Converted to a WBS`. It stays one change, to be ticked on its own, also when another change lies between the first and the last line. A `<<kanban>>` left on a board's title means nothing, so adding or removing it is only a change of the line.

**Matching.** Ids follow positions, so items are matched by content, in this order:

1. Columns: the same name (first those with the same cards); then at least half of the cards the same; then the only unmatched column in the same place, if both are empty or the names are similar.
2. Cards: the same text, label, colour and sub-items in the same column; the same across columns if there is one of them on each side; then the same text alone, in that order.
3. Cards with another text: similar text (letter pairs, 0.75 or more, numbers equal) where each is the other's one best match, first within a column; then the only unmatched card in the same place with the same label, colour and sub-items; then similar text across columns. These are guesses and the group says "probable". Above 20,000 comparisons, similarity is not tried.
4. Sub-items: within their card; a text left over once on each side moved between cards.

Where two readings are possible, the items are reported as removed and added. A card has "moved within" a column only if it is outside the longest run of cards that kept their order.

**Applying.** A move is two places in the source. Groups of the line diff that hold two ends of one item are joined into one group with several regions (`more`, read through `hunksOf`), and changes between them stay groups of their own. `kanban-depends.ts` also joins groups that cannot be applied one without the other: a move into a column that is added or moved by the same proposal, a text of several lines, and any other choice that would hang a card or sub-item under another item than both boards do. If the joined change cannot be described, its parts are kept and none of them can be ticked. A source that can't be read as a board (includes, mostly preprocessor code, errors, several first-level lines) gets the WBS review.

**The picture.** On a laid-out board Version history finds a changed item by its node id (`data-kanban-node`, the id of its own side) and outlines its box, so equal texts and the heading of a column with a limit are marked too. Otherwise (a WBS, a mindmap, or a board shown as the engine's tree) the item is found by its words; the engine writes each word as an element of its own, which are read as a line.

**Rules files.** `kinds: ["kanban"]` applies to boards; `["wbs"]` does not.

**Known gaps**

- In the engine's tree (a WBS, or a board the layout cannot place) a highlight is found by the first line of the text, so two items with the same text are not marked.
- A column renamed while all its cards are replaced reads as removed and added.
- Arrows between aliases, which a board does not draw, are reported as unclassified changes.

## 14. Step 3 notes: Mermaid import

`packages/mermaid-import/src/kanban.ts` (with `kanban-metadata.ts`) turns a Mermaid `kanban` into a board. It works where the other Mermaid diagrams convert: pasting into an empty editor, the Open dialog, and `.mmd` files that are dropped or launched, also inside a Markdown ` ```mermaid ` fence. It loads with the converter, on demand. The command line does not convert Mermaid.

| Mermaid                                 | On the board                                                                               |
| --------------------------------------- | ------------------------------------------------------------------------------------------ |
| `title:` in front matter                | The board title. Without one the board has none (a plain `*` line)                         |
| A node at the first node's indentation  | A column                                                                                   |
| A node indented further                 | A card of the column above, however deep. There are no sub-items                           |
| `id[Text]`, `[Text]`, `Text`, any shape | The text. Ids are not kept                                                                 |
| Quoted and markdown strings, `<br/>`    | A card of several lines; bold and italics stay                                             |
| `assigned`                              | A further line on the card                                                                 |
| `ticket`                                | A further line. With `ticketBaseUrl`, a link `[[url ticket]]`, for `http` and `https` only |
| `priority: High`                        | The `<<high>>` label                                                                       |
| `priority: Very High`                   | The `<<high>>` label and the line "Very High priority"                                     |
| Any other priority                      | A line: "Low priority", "Very Low priority" or "Priority: …"                               |
| `label` in metadata                     | Replaces the text, as in Mermaid                                                           |
| `%%` comments                           | `'` comments                                                                               |

**Why lines on the card.** A board has no fields for a person or a ticket, and the card's words are what every tool shows. Blocked and done are never set: Mermaid has neither.

**Reported as left out or approximated**, with line numbers: Very High and other priorities, `:::` classes, icons, other metadata keys, a person or priority on a column, directives and other configuration, a metadata block that is not closed, a card indented below another, a column indented less than the first (Mermaid refuses the chart), text in front of a bracket that Mermaid would hide, a ticket that could not be linked, and what did not fit in 99,000 characters.

**Kept literal.** Text that PlantUML, the preprocessor or the board would read as markup, a label or a limit is written with `<U+…>` codes, so the card shows what Mermaid said. Those codes are what the source and the card's text field show.

**Known gaps**

- The metadata is read with a small reader, not a YAML library: one `key: value` per line or between commas. Anchors, block scalars and nested values are not read.
- A ticket link shows its full address in the source, the card's text field and the outline.
- A person, a ticket and a priority are ordinary lines and look like the rest of the card.
- Checked against Mermaid 11.17's lexer and database code and its documentation, not by running Mermaid.

## 15. Step 3 notes: AI edits

The AI assistant changes and drafts boards as it does other diagrams: with a provider or by copying the prompt, always reviewed before anything is applied, and one undo step.

**Ways in.** **Ask AI to change this…** on a card or a column (context menu and side panel), **Ask AI to change the board…** (the menu of the title or the background, and the board panel), **Ask AI…** in the preview's More menu and Stage mode, and the command **Ask AI to change the selection…**. A card is sent as the selection with its sub-items, a column with its cards. A new board can be drafted from the New document window, also from pasted material or a picture.

**Prompt.** The board syntax in a few lines, and the rules: keep the `@startkanban` and `@endkanban` lines, keep what was not asked about, invent no people, dates or labels.

**Checks** (`features/ai-edits/kanban-checks.ts`, after the WBS tree checks):

- The answer is still a board: it starts with `@startkanban` (an `@startwbs` answer is refused, with or without `<<kanban>>`, which means nothing on a board), one first-level line, no skipped level, closed multi-line cards, and columns if there were any.
- An AI edit of a WBS diagram that comes back as `@startkanban` is refused in the same way.
- No `!include`, `!if`, procedure or other line starting with `!` or `@` is added or changed. A plain `!theme name` line is allowed.
- Cards, columns and sub-items that are gone are named in the review. They are found by content, as in the change review, so a text rewritten beyond recognition is named too.
- A limit that is now exceeded is a warning, and an added link is flagged.
- A move of the selected card or column counts as inside the selection. Any other change outside it starts unchecked and needs a confirmation.

**Review.** The change groups of [section 13](#13-step-3-notes-change-review), with before and after drawn as boards.

**Known gaps**

- Changes on neighbouring lines of the source are one group. Two moves, or a move and a new card, can then read "Move 2 cards" or "Add 1 card, move 1 card" and can't be ticked separately.
- Changes that depend on each other are one tick: a move and the column it needs, or a move next to a change that cannot be read, which then has no tick.
- Ticking one change of a proposal gives what its words say, not a part of the proposal as a whole. Where a card is read as removed and added (not as moved), ticking only the addition leaves two cards.
- A card whose text and label are both changed much is shown as removed and added.
- The rules were not tried against a real model. The eval tasks have no boards yet.
