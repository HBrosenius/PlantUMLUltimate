import { describe, expect, it } from "vitest";
import { colorOrFallback, safeCssColor, withSafeAuthorColor } from "./safe-css-color";

describe("safeCssColor", () => {
  it.each([
    "#abc",
    "#abcd",
    "#2563EB",
    "#2563ebff",
    "rgb(1, 2, 3)",
    "rgba(1,2,3,0.5)",
    "rgb(10%, 20%, 30%)",
    "hsl(120, 50%, 50%)",
    "hsla(120deg, 50%, 50%, .5)",
  ])("accepts %s", (value) => expect(safeCssColor(value)).toBe(value));

  it.each([
    "red",
    "red;background:url(javascript:alert(1))",
    "red;--x:url(https://evil/)",
    "url(https://evil/)",
    "var(--x)",
    "expression(alert(1))",
    "#fff;color:red",
    "#ggg",
    "#12345",
    '#fff"',
    "#fff'",
    "\\72ed",
    "#fff\n",
    "#fff/*x*/",
    "rgb(1,2,3);x:y",
    "rgb(var(--x),2,3)",
    "rgb(1,2,3) url(x)",
    `#${"a".repeat(5000)}`,
    "",
    undefined,
    42,
    { toString: () => "#fff" },
  ])("rejects %s", (value) => expect(safeCssColor(value)).toBeUndefined());
});

describe("author colours", () => {
  it("replaces a hostile stored author colour and keeps a valid one", () => {
    const hostile = { author: { id: "a", name: "A", color: "red;background:url(javascript:alert(1))" } };
    expect(withSafeAuthorColor(hostile).author.color).toBe("#64748b");
    expect(withSafeAuthorColor({ author: { id: "a", name: "A", color: "#2563eb" } }).author.color).toBe("#2563eb");
    expect(withSafeAuthorColor<{ author?: { color: string } }>({}).author).toBeUndefined();
    expect(colorOrFallback("url(x)")).toBe("#64748b");
  });
});
