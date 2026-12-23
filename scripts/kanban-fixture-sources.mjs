/** Boards beyond the example ones, for the layout's unit tests: surroundings, rich cards and what it can't place. */
const board = (...lines) => ["@startwbs", ...lines, "@endwbs"].join("\n");

export const sources = {
  surroundings: board(
    "title My title",
    "header The header",
    "footer The footer",
    "caption A caption",
    "legend right",
    "  A legend",
    "endlegend",
    "* Board <<kanban>>",
    "** To do",
    "*** Card <<blocked>>",
    "** Done",
  ),
  "rich-cards": board(
    "* T <<kanban>>",
    "** <&star> Col (max 3)",
    "***:A table",
    "|= a |= b |",
    "| 1 | 2 |",
    ";",
    "*** <&clock> <u>under</u> <s>strike</s> <back:yellow>back</back>",
    "***:one",
    "----",
    "two",
    "* point;",
    "*** <size:20>big</size> <<blocked>>",
    "**** <&star> sub <b>bold</b>",
  ),
  boxless: board("* B <<kanban>>", "**_ Without a box", "***_ A boxless card", "*** Card below", "** Empty"),
  scaled: board("scale 2", "* S <<kanban>>", "** A", "*** Card", "** B"),
  "hand-drawn": board("!option handwritten true", "* H <<kanban>>", "** A", "*** Card"),
  framed: board("mainframe Frame", "* F <<kanban>>", "** A", "*** Card"),
};
