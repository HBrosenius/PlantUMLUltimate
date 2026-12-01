import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { AppShellSkeleton } from "./AppShellSkeleton";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

it("paints the same app-shell outline from index.html that the restoring state renders", () => {
  const root = /<div id="root">([\s\S]*?)<\/div>\s*<noscript>/.exec(html)?.[1];
  expect(root?.replace(/>\s+</g, "><").trim()).toBe(renderToStaticMarkup(<AppShellSkeleton message="Loading…" />));
});

it("styles every skeleton class inline, so the outline paints before any stylesheet loads", () => {
  const markup = renderToStaticMarkup(<AppShellSkeleton message="" />);
  const classes = [...markup.matchAll(/class="([^"]+)"/g)].map((match) => match[1]);
  const style = /<style>([\s\S]*?)<\/style>/.exec(html)?.[1] ?? "";
  for (const name of classes) expect(style).toContain(`.${name}`);
});
