/**
 * Turns an example title into a tidy file name such as "product-launch-plan.pumlu".
 * It is its own file so the main chunk does not load the starter examples, which belong to the lazy New document dialog.
 */
export function exampleFileName(example: { title: string }): string {
  const slug = example.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${slug || "example"}.pumlu`;
}
