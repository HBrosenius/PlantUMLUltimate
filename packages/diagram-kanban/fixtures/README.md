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

To read a board yourself: it is a PlantUML WBS whose first node ends with `<<kanban>>`. Lines inside `<style>` and
`/' '/` comments are not nodes.

After changing a board, run `UPDATE_BOARD_JSON=1 npx vitest run packages/diagram-kanban/src/fixtures.test.ts`.
