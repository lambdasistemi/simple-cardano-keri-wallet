import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { folder, sckw } from "./support/cli.js";

const guide = readFileSync(
  new URL("../../../docs/user-guide.md", import.meta.url),
  "utf8",
);

/** The text of the fenced block that follows a marker line naming the command it quotes. */
const quoted = (command: string): string => {
  const marker = `<!-- quoted from the program: ${command} -->`;
  const at = guide.indexOf(marker);
  assert.ok(at >= 0, `the guide has no block quoted from \`${command}\``);
  const open = guide.indexOf("```text\n", at);
  const close = guide.indexOf("\n```", open + 8);
  assert.ok(
    open >= 0 && close > open,
    `no fenced block after the marker of \`${command}\``,
  );
  return guide.slice(open + 8, close + 1);
};

for (const args of [
  ["--help"],
  ["balance", "--help"],
  ["pay", "--help"],
  ["kel", "--help"],
]) {
  test(`the guide quotes \`sckw ${args.join(" ")}\` as the program prints it`, async () => {
    const run = await sckw(args, { cwd: folder() });
    assert.equal(run.status, 0);
    // the first line names the version and the commit, which change with every build: the quotation starts after it
    const body = run.stdout
      .slice(run.stdout.indexOf("\n") + 1)
      .replace(/^\n/, "");
    assert.equal(quoted(`sckw ${args.join(" ")}`), body);
  });
}
