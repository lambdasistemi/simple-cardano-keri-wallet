import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../src/cli.js", import.meta.url));

const sckw = (...args: string[]) =>
  spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });

test("--help prints the usage of both commands and succeeds", () => {
  const { status, stdout } = sckw("--help");
  assert.equal(status, 0);
  assert.match(stdout, /^\s+balance\b/m);
  assert.match(stdout, /pay --to <address> --amount <lovelace>/);
});

test("an unknown command prints the usage and fails", () => {
  const { status, stdout, stderr } = sckw("withdraw");
  assert.notEqual(status, 0);
  assert.equal(stdout, "");
  assert.match(stderr, /Usage: sckw/);
  assert.match(stderr, /pay --to <address> --amount <lovelace>/);
});

test("no command prints the usage and fails", () => {
  const { status, stderr } = sckw();
  assert.notEqual(status, 0);
  assert.match(stderr, /Usage: sckw/);
});

test("a command not yet built fails and says so", () => {
  for (const command of ["balance", "pay"]) {
    const { status, stderr } = sckw(command);
    assert.notEqual(status, 0, command);
    assert.match(stderr, /not available in this version/, command);
  }
});
