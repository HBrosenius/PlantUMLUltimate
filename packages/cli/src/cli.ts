import { run } from "./run";

// Entry point of the bundle (dist/cli.mjs). Output goes through process.stdout.write; the exit status is set
// with process.exitCode so buffered output is flushed before the process ends.
process.exitCode = await run(process.argv.slice(2), {
  cwd: process.cwd(),
  stdout: (text) => void process.stdout.write(text),
  stderr: (text) => void process.stderr.write(text),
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
