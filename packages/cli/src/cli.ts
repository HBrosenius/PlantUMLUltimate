import { readFileSync } from "node:fs";
import { run } from "./run";

/** The package version, read from the package.json next to `bin/` and `dist/` (also correct when run from src/). */
function packageVersion(): string {
  try {
    const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
      version?: string;
    };
    return manifest.version ?? "0.0.0";
  } catch {
    return "0.0.0";
  }
}

// Entry point of the bundle (dist/cli.mjs). Output goes through process.stdout.write; the exit status is set
// with process.exitCode so buffered output is flushed before the process ends.
process.exitCode = await run(process.argv.slice(2), {
  cwd: process.cwd(),
  version: packageVersion(),
  stdout: (text) => void process.stdout.write(text),
  stderr: (text) => void process.stderr.write(text),
  serveMcp: async () => {
    const { serveMcp } = await import("./mcp");
    return serveMcp({
      input: process.stdin,
      write: (line) => void process.stdout.write(line),
      log: (text) => void process.stderr.write(`plantuml-studio: ${text}\n`),
      cwd: process.cwd(),
      version: packageVersion(),
    });
  },
  readStdin: async (maxBytes) => {
    if (process.stdin.isTTY) return "tty";
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
      size += chunk.length;
      if (size > maxBytes) return undefined;
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  },
});
