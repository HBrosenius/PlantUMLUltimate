# Example boards

Each `name.puml` is a Kanban board, and `name.json` says what a reader should find in it. Other tools may copy both
and test against them. `../src/fixtures.test.ts` checks that they agree with this package.

The JSON:

| Field              | Meaning                                                                                                                     |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| `title`            | The board title; `""` when there is none                                                                                    |
| `columns`          | In source order. A column written with `-` markers is drawn left of the others, the last one leftmost                       |
| `columns[].name`   | The column text without the limit; may be `""`                                                                              |
| `columns[].limit`  | The number in a trailing `(max N)`, else `null`                                                                             |
| `cards`            | Top to bottom, in source order                                                                                              |
| `cards[].text`     | Lines joined with `\n`. A link gives its words. Creole such as `<b>` stays as written. `""` for a card that is only a label |
| `cards[].label`    | The `<<name>>` at the end, else `null`. `blocked`, `high` and `done` have colours                                           |
| `cards[].color`    | The `[#colour]` with its `#`, else `null`                                                                                   |
| `cards[].subItems` | Everything below the card, in source order; `level` 1 is directly below it                                                  |

## Reading a board yourself

A board is written between `@startkanban` and `@endkanban` (PlantUML itself does not know these two lines), with the
node lines of a PlantUML WBS. The one `*` node is the title, `**` nodes are columns, `***` nodes are cards and deeper
nodes are sub-items. A title is optional: a plain `*` line, with nothing after the marker, is a board with no title.

Which kind a file is:

- The first line that starts with `@startwbs` or `@startkanban` decides. Spaces before it and the letter case do not
  matter, and anything after the word, such as a name in `@startkanban myboard`, is ignored. Other diagrams above it,
  such as an `@startuml` block, do not change this.
- A file with an `@startgantt` line anywhere is a Gantt chart.
- To decide the kind, this app also counts a start line that is inside a `/' '/` comment.
- A file that starts with `@startwbs` is a WBS, also when its first node ends with `<<kanban>>` (how boards were
  written before), and also when an `@startkanban` block follows it.

What is read as the board:

- Only the first `@startkanban` block: from that line to the first `@endkanban` or `@endwbs` line after it. Lines
  before and after are not read, and editing the board in this app keeps them.
- That end line ends the block also inside `<style>` or a `:...;` text. Inside a `/' '/` comment that starts a line it
  does not.
- A board closed by `@endwbs` is an error (`missing-end`) and is still read. So is a WBS closed by `@endkanban`.
- With no end line everything after the start line is read, and it is an error (`missing-end`).
- This app does not edit a board that has a `missing-end` error.
- A file of more than 100,000 characters, counting what is outside the block, is not read.
- Lines inside `<style>` and `/' '/` comments are not nodes.
- `<<kanban>>` at the end of the title line is not part of the title and is no problem, also when it is all the line
  has.

To draw a board with a PlantUML tool, write the two lines as `@startwbs` and `@endwbs`, and give an empty title line a
text such as `<<kanban>>`, which is drawn as an empty box.

## Rule cases

`cases/` has one small file for each rule above, with a JSON file of its own shape:

| Field      | Meaning                                                                                                                                                              |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kind`     | `"kanban"` or `"wbs"`                                                                                                                                                |
| `problems` | Each with `severity` (`error`, `warning` or `info`) and `code`, in the order found. A board gives its own; a WBS those of the WBS reader, which reads the whole file |
| `board`    | Only for `"kanban"`: the board data, as described above                                                                                                              |

`problems` holds what the readers in `packages/` report. The app adds its own notes, such as the offer to turn a marked
WBS into a board. `../src/cases.test.ts` checks the cases.

After changing a board or a case, run `UPDATE_BOARD_JSON=1 npx vitest run packages/diagram-kanban`.
