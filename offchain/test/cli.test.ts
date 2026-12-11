import assert from "node:assert/strict";
import { test } from "node:test";
import { folder, sckw } from "./support/cli.js";

const here = folder();
const lines = (text: string): string[] =>
  text.split("\n").filter((l) => l !== "");

test("--version prints the program, its version and the commit it was built from", async () => {
  const { status, stdout } = await sckw(["--version"], { cwd: here });
  assert.equal(status, 0);
  assert.match(
    stdout,
    /^sckw \d+\.\d+\.\d+ \(commit ([0-9a-f]{7,40}|unknown)\)\n$/,
  );
});

test("--help names the version first and fits one screen, each command with a line of its own", async () => {
  const { status, stdout } = await sckw(["--help"], { cwd: here });
  assert.equal(status, 0);
  const text = lines(stdout);
  assert.match(text[0]!, /^sckw \d+\.\d+\.\d+ \(commit /);
  assert.ok(text.length <= 30, `${text.length} lines`);
  assert.ok(text.some((l) => /^\s+balance\s+\S/.test(l)));
  assert.ok(text.some((l) => /^\s+pay\s+\S/.test(l)));
  assert.ok(text.some((l) => /^\s+kel\s+\S/.test(l)));
  assert.ok(
    text.some((l) => /sckw (pay|balance) --help/.test(l)),
    "no pointer to the help of a command",
  );
});

test("sckw with no command prints the overview and fails as a usage error", async () => {
  const { status, stdout, stderr } = await sckw([], { cwd: here });
  assert.equal(status, 2);
  assert.equal(stdout, "");
  assert.match(stderr, /^sckw \d+\.\d+\.\d+ /);
});

test("balance --help shows only that command: its settings, each described, and the variables it reads", async () => {
  const { status, stdout } = await sckw(["balance", "--help"], { cwd: here });
  assert.equal(status, 0);
  assert.match(stdout, /^sckw \d+\.\d+\.\d+ \(commit /);
  for (const flag of [
    "--koios-url",
    "--network-magic",
    "--wallet",
    "--config",
  ]) {
    const line = stdout.split("\n").find((l) => l.includes(flag));
    assert.ok(line, flag);
  }
  assert.match(stdout, /SINGULAR_KOIOS_URL/);
  assert.match(stdout, /SCKW_WALLET/);
  assert.doesNotMatch(stdout, /--passphrase-fd/);
  assert.doesNotMatch(stdout, /--amount/);
});

test("pay --help shows its options, the variables it reads, and one example", async () => {
  const { status, stdout } = await sckw(["pay", "--help"], { cwd: here });
  assert.equal(status, 0);
  for (const flag of [
    "--to",
    "--amount",
    "--passphrase-fd",
    "--vault",
    "--timeout",
    "--koios-url",
  ]) {
    assert.ok(
      stdout.split("\n").some((l) => l.includes(flag)),
      flag,
    );
  }
  assert.match(stdout, /SINGULAR_VAULT/);
  assert.match(stdout, /^\s+sckw pay --to addr_test1/m);
});

test("a mistyped command is refused in a short error that names the nearest command", async () => {
  const { status, stdout, stderr } = await sckw(["pya"], { cwd: here });
  assert.equal(status, 2);
  assert.equal(stdout, "");
  assert.ok(lines(stderr).length <= 3, stderr);
  assert.match(stderr, /pay/);
});

test("a missing required option is a one-line usage error that points at the command's help", async () => {
  const { status, stderr } = await sckw(["pay", "--amount", "1000000"], {
    cwd: here,
  });
  assert.equal(status, 2);
  assert.match(stderr, /--to/);
  assert.match(stderr, /sckw pay --help/);
  assert.ok(lines(stderr).length <= 3, stderr);
});
