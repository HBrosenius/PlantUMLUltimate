/** Boards beyond the example ones, for the layout's unit tests: surroundings, rich cards and what it can't place. */
const board = (...lines) => ["@startkanban", ...lines, "@endkanban"].join("\n");

export const sources = {
  surroundings: board(
    "title My title",
    "header The header",
    "footer The footer",
    "caption A caption",
    "legend right",
    "  A legend",
    "endlegend",
    "* Board",
    "** To do",
    "*** Card <<blocked>>",
    "** Done",
  ),
  "rich-cards": board(
    "* T",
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
  boxless: board("* B", "**_ Without a box", "***_ A boxless card", "*** Card below", "** Empty"),
  scaled: board("scale 2", "* S", "** A", "*** Card", "** B"),
  "hand-drawn": board("!option handwritten true", "* H", "** A", "*** Card"),
  "no-title": board("*", "** To do", "*** Card", "** Done"),
  framed: board("mainframe Frame", "* F", "** A", "*** Card"),
};
