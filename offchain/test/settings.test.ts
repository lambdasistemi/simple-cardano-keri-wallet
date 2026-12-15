import assert from "node:assert/strict";
import { test } from "node:test";
import { replayServer } from "./support/replay-server.js";
import {
  fixturePassphrase,
  fixtureVaultPath,
  recording,
} from "./support/world.js";
import { folder, sckw, walletFile } from "./support/cli.js";

const lines = (text: string): string[] =>
  text.split("\n").filter((l) => l !== "");

test("a missing chain address is refused in one line naming the flag, the variable and the key", async () => {
  const dir = folder({ "sckw.json": walletFile() });
  const run = await sckw(["balance"], { cwd: dir });
  assert.equal(run.status, 1);
  assert.equal(run.stdout, "");
  const refusal = lines(run.stderr);
  assert.equal(refusal.length, 1, run.stderr);
  assert.match(refusal[0]!, /--koios-url/);
  assert.match(refusal[0]!, /SINGULAR_KOIOS_URL/);
  assert.match(refusal[0]!, /"koios-url"/);
  assert.match(refusal[0]!, /singular\.json/);
});

test("a missing network is refused in one line naming the flag, the variable and the key", async () => {
  const dir = folder({
    "singular.json": { "koios-url": "http://127.0.0.1:9" },
    "sckw.json": walletFile(),
  });
  const run = await sckw(["balance"], { cwd: dir });
  assert.equal(run.status, 1);
  const refusal = lines(run.stderr);
  assert.equal(refusal.length, 1, run.stderr);
  assert.match(refusal[0]!, /--network-magic/);
  assert.match(refusal[0]!, /SINGULAR_NETWORK_MAGIC/);
  assert.match(refusal[0]!, /"network-magic"/);
});

test("missing wallet settings are refused in one line naming the flag, the variable and the file", async () => {
  const dir = folder({
    "singular.json": { "koios-url": "http://127.0.0.1:9", "network-magic": 1 },
  });
  const run = await sckw(["balance"], { cwd: dir });
  assert.equal(run.status, 1);
  const refusal = lines(run.stderr);
  assert.equal(refusal.length, 1, run.stderr);
  assert.match(refusal[0]!, /--wallet/);
  assert.match(refusal[0]!, /SCKW_WALLET/);
  assert.match(refusal[0]!, /sckw\.json/);
});

test("a wallet setting that is absent from the wallet file is refused naming its key", async () => {
  const { identifier: _identifier, ...without } = walletFile() as Record<
    string,
    unknown
  >;
  const dir = folder({
    "singular.json": { "koios-url": "http://127.0.0.1:9", "network-magic": 1 },
    "sckw.json": without,
  });
  const run = await sckw(["balance"], { cwd: dir });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /"identifier"/);
  assert.match(run.stderr, /sckw\.json/);
});

test("keys of singular.json that sckw does not read are ignored, and the chain is asked", async () => {
  const server = await replayServer(recording);
  try {
    const dir = folder({
      "singular.json": {
        "koios-url": server.url,
        "network-magic": 1,
        blueprint: "contracts/plutus.json",
        "state-token": "POLICY.NAME",
        "state-dir": "reg",
        registry: "somewhere",
      },
      "sckw.json": walletFile(),
    });
    const run = await sckw(["balance"], { cwd: dir });
    assert.equal(run.status, 0, run.stderr);
    assert.ok(server.requests.length > 0, "the chain was never asked");
  } finally {
    await server.close();
  }
});

test("a flag beats the variable, and the variable beats the file", async () => {
  const flagged = await replayServer(recording);
  const variable = await replayServer(recording);
  const filed = await replayServer(recording);
  try {
    const dir = folder({
      "singular.json": { "koios-url": filed.url, "network-magic": 1 },
      "sckw.json": walletFile(),
    });
    const byFlag = await sckw(["balance", "--koios-url", flagged.url], {
      cwd: dir,
      env: { SINGULAR_KOIOS_URL: variable.url },
    });
    assert.equal(byFlag.status, 0, byFlag.stderr);
    const byVariable = await sckw(["balance"], {
      cwd: dir,
      env: { SINGULAR_KOIOS_URL: variable.url },
    });
    assert.equal(byVariable.status, 0, byVariable.stderr);
    const byFile = await sckw(["balance"], { cwd: dir });
    assert.equal(byFile.status, 0, byFile.stderr);
    assert.deepEqual(
      [flagged, variable, filed].map((s) => s.requests.length > 0),
      [true, true, true],
    );
    // each run asked exactly one provider: the three servers were asked the same number of times
    assert.equal(flagged.requests.length, variable.requests.length);
    assert.equal(variable.requests.length, filed.requests.length);
  } finally {
    await Promise.all([flagged.close(), variable.close(), filed.close()]);
  }
});

test("a settings file that names a passphrase is refused, and the passphrase is not echoed", async () => {
  const dir = folder({
    "singular.json": {
      "koios-url": "http://127.0.0.1:9",
      "network-magic": 1,
      vault: fixtureVaultPath,
      passphrase: "do-not-print-this",
    },
    "sckw.json": walletFile(),
  });
  const run = await sckw(["balance"], { cwd: dir });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /passphrase/);
  assert.doesNotMatch(run.stdout + run.stderr, /do-not-print-this/);
});

test("a passphrase given as an argument value is a usage error that does not repeat it", async () => {
  const dir = folder({
    "singular.json": {
      "koios-url": "http://127.0.0.1:9",
      "network-magic": 1,
      vault: fixtureVaultPath,
    },
    "sckw.json": walletFile(),
  });
  const run = await sckw(
    [
      "pay",
      "--to",
      "addr_test1vzswt08580yuq89mf0zkgdy8g23ex25zaxuv0h68e4mmhxgs248vm",
      "--amount",
      "1000000",
      "--passphrase",
      "do-not-print-this",
    ],
    { cwd: dir },
  );
  assert.equal(run.status, 2);
  assert.match(run.stderr, /--passphrase-fd/);
  assert.doesNotMatch(run.stdout + run.stderr, /do-not-print-this/);
});

test("a wrong passphrase is refused before the chain is asked anything", async () => {
  const server = await replayServer(recording);
  try {
    const dir = folder({
      "singular.json": {
        "koios-url": server.url,
        "network-magic": 1,
        vault: fixtureVaultPath,
      },
      "sckw.json": walletFile(),
    });
    const run = await sckw(
      [
        "pay",
        "--passphrase-fd",
        "3",
        "--to",
        "addr_test1vzswt08580yuq89mf0zkgdy8g23ex25zaxuv0h68e4mmhxgs248vm",
        "--amount",
        "1000000",
      ],
      { cwd: dir, passphrase: "the wrong one" },
    );
    assert.equal(run.status, 1);
    assert.equal(lines(run.stderr).length, 1, run.stderr);
    assert.match(run.stderr, /vault/);
    assert.doesNotMatch(run.stdout + run.stderr, /the wrong one/);
    assert.deepEqual(server.requests, []);
  } finally {
    await server.close();
  }
});

test("a vault that is not there is refused naming the file, before the chain is asked", async () => {
  const server = await replayServer(recording);
  try {
    const dir = folder({
      "singular.json": {
        "koios-url": server.url,
        "network-magic": 1,
        vault: "no-such.vault",
      },
      "sckw.json": walletFile(),
    });
    const run = await sckw(
      [
        "pay",
        "--passphrase-fd",
        "3",
        "--to",
        "addr_test1vzswt08580yuq89mf0zkgdy8g23ex25zaxuv0h68e4mmhxgs248vm",
        "--amount",
        "1000000",
      ],
      { cwd: dir, passphrase: "irrelevant" },
    );
    assert.equal(run.status, 1);
    assert.match(run.stderr, /no-such\.vault/);
    assert.deepEqual(server.requests, []);
  } finally {
    await server.close();
  }
});

test("the right passphrase never appears in anything the program prints", async () => {
  const server = await replayServer(recording);
  try {
    const dir = folder({
      "singular.json": {
        "koios-url": server.url,
        "network-magic": 1,
        vault: fixtureVaultPath,
      },
      "sckw.json": walletFile(),
    });
    // more than the wallet holds: the program reads the chain, plans, and refuses before asking anyone to sign
    const run = await sckw(
      [
        "pay",
        "--passphrase-fd",
        "3",
        "--to",
        "addr_test1vzswt08580yuq89mf0zkgdy8g23ex25zaxuv0h68e4mmhxgs248vm",
        "--amount",
        "900000000000",
      ],
      { cwd: dir, passphrase: fixturePassphrase },
    );
    assert.equal(run.status, 1, run.stderr);
    assert.ok(
      server.requests.length > 0,
      "the vault opened, so the chain should have been read",
    );
    assert.doesNotMatch(
      run.stdout + run.stderr,
      new RegExp(fixturePassphrase.replace(/'/g, ".")),
    );
    assert.doesNotMatch(run.stdout + run.stderr, /passphrase/i);
  } finally {
    await server.close();
  }
});

test("the value given to --passphrase-fd is never printed, whatever it looks like", async () => {
  const dir = folder({
    "singular.json": {
      "koios-url": "http://127.0.0.1:9",
      "network-magic": 1,
      vault: fixtureVaultPath,
    },
    "sckw.json": walletFile(),
  });
  for (const value of ["correct horse battery", "123456", "hunter2", "3x"]) {
    const run = await sckw(
      [
        "pay",
        "--passphrase-fd",
        value,
        "--to",
        "addr_test1vzswt08580yuq89mf0zkgdy8g23ex25zaxuv0h68e4mmhxgs248vm",
        "--amount",
        "1000000",
      ],
      { cwd: dir },
    );
    assert.equal(run.status, 1, `${value}: ${run.stderr}`);
    assert.ok(
      !(run.stdout + run.stderr).includes(value),
      `the value "${value}" was printed: ${run.stderr}`,
    );
    assert.match(run.stderr, /--passphrase-fd/);
  }
});

test("the passphrase is the first line of the descriptor: a writer that keeps it open does not stop the program", async () => {
  const server = await replayServer(recording);
  try {
    const dir = folder({
      "singular.json": {
        "koios-url": server.url,
        "network-magic": 1,
        vault: fixtureVaultPath,
      },
      "sckw.json": walletFile(),
    });
    const run = await sckw(
      [
        "pay",
        "--passphrase-fd",
        "3",
        "--to",
        "addr_test1vzswt08580yuq89mf0zkgdy8g23ex25zaxuv0h68e4mmhxgs248vm",
        "--amount",
        "900000000000",
      ],
      { cwd: dir, passphrase: fixturePassphrase, writerStaysOpen: true },
    );
    assert.notEqual(
      run.status,
      -1,
      "the program was still waiting for the descriptor to close",
    );
    assert.equal(run.status, 1, run.stderr);
    assert.ok(
      server.requests.length > 0,
      "the vault should have opened with the first line, and the chain been read",
    );
  } finally {
    await server.close();
  }
});

// The three settings the wallet's address depends on besides the checkpoint's: the application policy of the registry's
// release, the attestation policy and the attestation window in minutes. Each is refused before any request.
const refusedBeforeAnyRequest = async (
  changes: Record<string, unknown>,
  expected: RegExp,
): Promise<void> => {
  const dir = folder({
    "singular.json": { "koios-url": "http://127.0.0.1:9", "network-magic": 1 },
    "sckw.json": walletFile(changes),
  });
  const run = await sckw(["balance"], { cwd: dir });
  assert.equal(run.status, 1);
  assert.match(run.stderr, expected);
  assert.doesNotMatch(run.stderr, /ECONNREFUSED|fetch failed/);
};

test("an absent application policy, attestation policy or attestation window is refused naming its key", async () => {
  for (const key of [
    "application-policy",
    "attestation-policy",
    "attestation-window-minutes",
  ]) {
    const { [key]: _absent, ...without } = walletFile() as Record<
      string,
      unknown
    >;
    const dir = folder({
      "singular.json": {
        "koios-url": "http://127.0.0.1:9",
        "network-magic": 1,
      },
      "sckw.json": without,
    });
    const run = await sckw(["balance"], { cwd: dir });
    assert.equal(run.status, 1, key);
    assert.match(run.stderr, new RegExp(`"${key}"`), key);
  }
});

test("a malformed application policy, attestation policy or attestation window is refused before any request", async () => {
  await refusedBeforeAnyRequest(
    { "application-policy": "c1".repeat(27) },
    /"application-policy" is 28 bytes/,
  );
  await refusedBeforeAnyRequest(
    { "attestation-policy": "A7".repeat(28) },
    /"attestation-policy" is 28 bytes/,
  );
  for (const minutes of [0, -1, 1.5, "15"])
    await refusedBeforeAnyRequest(
      { "attestation-window-minutes": minutes },
      /"attestation-window-minutes" is a whole number of minutes, one or more/,
    );
});

test("a payment refuses a missing or malformed attestation setting before any request, as the balance does", async () => {
  const destination =
    "addr_test1vzswt08580yuq89mf0zkgdy8g23ex25zaxuv0h68e4mmhxgs248vm";
  const cases: [Record<string, unknown>, RegExp][] = [
    [
      { "attestation-policy": "A7".repeat(28) },
      /"attestation-policy" is 28 bytes/,
    ],
    [
      { "attestation-policy": "a7".repeat(27) },
      /"attestation-policy" is 28 bytes/,
    ],
    [
      { "attestation-window-minutes": 0 },
      /"attestation-window-minutes" is a whole number of minutes, one or more/,
    ],
    [
      { "attestation-window-minutes": 1.5 },
      /"attestation-window-minutes" is a whole number of minutes, one or more/,
    ],
    [
      { "attestation-window-minutes": "15" },
      /"attestation-window-minutes" is a whole number of minutes, one or more/,
    ],
  ];
  for (const [changes, expected] of cases) {
    const dir = folder({
      "singular.json": {
        "koios-url": "http://127.0.0.1:9",
        "network-magic": 1,
      },
      "sckw.json": walletFile(changes),
    });
    const run = await sckw(
      [
        "pay",
        "--to",
        destination,
        "--amount",
        "5000000",
        "--vault",
        "none.vault",
      ],
      { cwd: dir },
    );
    assert.equal(run.status, 1, JSON.stringify(changes));
    assert.match(run.stderr, expected);
    assert.doesNotMatch(run.stderr, /ECONNREFUSED|fetch failed/);
  }
  for (const key of ["attestation-policy", "attestation-window-minutes"]) {
    const { [key]: _absent, ...without } = walletFile() as Record<
      string,
      unknown
    >;
    const dir = folder({
      "singular.json": {
        "koios-url": "http://127.0.0.1:9",
        "network-magic": 1,
      },
      "sckw.json": without,
    });
    const run = await sckw(
      [
        "pay",
        "--to",
        destination,
        "--amount",
        "5000000",
        "--vault",
        "none.vault",
      ],
      { cwd: dir },
    );
    assert.equal(run.status, 1, key);
    assert.match(run.stderr, new RegExp(`lacks "${key}"`));
  }
});

test("a literal that JSON rounds to a whole number of minutes is refused as the fraction it is written as", async () => {
  for (const literal of ["0.99999999999999999", "1.0", "1e0", "15.0"]) {
    const valid = JSON.stringify(walletFile());
    const text = valid.replace(
      /"attestation-window-minutes":\d+/,
      `"attestation-window-minutes":${literal}`,
    );
    assert.notEqual(text, valid, literal);
    const dir = folder({
      "singular.json": {
        "koios-url": "http://127.0.0.1:9",
        "network-magic": 1,
      },
      "sckw.json": text,
    });
    for (const args of [
      ["balance"],
      [
        "pay",
        "--to",
        "addr_test1vzswt08580yuq89mf0zkgdy8g23ex25zaxuv0h68e4mmhxgs248vm",
        "--amount",
        "5000000",
        "--vault",
        "none.vault",
      ],
    ]) {
      const run = await sckw(args, { cwd: dir });
      assert.equal(run.status, 1, literal);
      assert.match(
        run.stderr,
        /"attestation-window-minutes" is a whole number of minutes, one or more/,
      );
      assert.doesNotMatch(run.stderr, /ECONNREFUSED|fetch failed/);
    }
  }
});

test("the attestation window is judged by the literal JSON keeps, whatever the spelling of its key and however often it is written", async () => {
  const keys = [
    "attestation-window-minutes",
    "\\u0061ttestation-window-minutes",
    "attestation\\u002dwindow-minutes",
    "attestation-window-\\u006dinutes",
  ];
  const fraction = "0.99999999999999999";
  let fractional = 0;
  for (const first of keys)
    for (const second of keys)
      for (const [a, b] of [
        ["15", fraction],
        [fraction, "15"],
        [fraction, fraction],
        ["15", "1e0"],
      ] as const) {
        const valid = JSON.stringify(walletFile());
        const text = valid.replace(
          /"attestation-window-minutes":\d+/,
          `"${first}":${a},"${second}":${b}`,
        );
        assert.notEqual(text, valid);
        const dir = folder({
          "singular.json": {
            "koios-url": "http://127.0.0.1:9",
            "network-magic": 1,
          },
          "sckw.json": text,
        });
        const run = await sckw(["balance"], { cwd: dir });
        const kept = b; // every spelling names the one key, and the last member is the one JSON keeps
        const refused = /\bwhole number of minutes\b/.test(run.stderr);
        // the value used is the last one written: refused exactly when that literal is not whole digits
        assert.equal(
          refused,
          !/^[0-9]+$/.test(kept),
          `${first}:${a} ${second}:${b} gave ${run.stderr}`,
        );
        if (refused) fractional++;
      }
  assert.ok(
    fractional > 0,
    "no fractional literal was refused: the test measures nothing",
  );
});
