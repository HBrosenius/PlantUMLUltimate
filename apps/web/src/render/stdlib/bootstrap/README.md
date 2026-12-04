# Bootstrap Icons (bundled)

- Source: https://github.com/plantuml/plantuml-stdlib, `stdlib/bootstrap1.13.1/bootstrap.puml` at commit 6a9993f714ef61f4cd565726531d142151f86389
- Icons: https://github.com/twbs/icons (Bootstrap Icons 1.13.1), MIT, Copyright (c) 2019-2024 The Bootstrap Authors (see LICENSE)
- Packed on: 2026-12-04
- 2078 icons, used in PlantUML as `<$bi-NAME>` after `!include <bootstrap/bootstrap>` (or `<bootstrap1.13.1/bootstrap>`)

These files are data, packed by `node scripts/update-bootstrap-stdlib.mjs`. Nothing here is fetched at runtime.

- Upstream is one 1 MB include file with one `sprite bi-NAME <svg ...>` block per icon. Here `index.json` maps each
  icon name (without the `bi-` prefix) to its bucket, and `bucket-<id>.json` holds the icons of that bucket. The
  bucket is the icon name's first character: digits and `a` go to `0a`, then `b`, `c`, `de`, `f`, `gh`,
  `ik`, `l`, `mo`, `p`, `qr`, `s`, `tu`, `vz`.
- An icon is the `d` attribute of its single `<path>`, or a list of elements: a plain path is its `d`, a path with
  `fill-rule="evenodd"` is its `d` after a `!`, and any other element is its whole text. `render/bootstrap-icons.ts`
  regenerates the exact upstream sprite block, and the script checks that for every icon before writing.
- `!include <bootstrap/bootstrap>` expands to the blocks of the icons the diagram uses, not the whole file.
- `manifest.json` records the commit, date, counts and bucket sizes.

Refresh with `node scripts/update-bootstrap-stdlib.mjs`. Do not edit these files by hand.
