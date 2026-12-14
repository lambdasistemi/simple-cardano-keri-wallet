import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { koios } from "../src/chain/koios.js";
import { httpTransport } from "../src/chain/transport.js";
import { removeToken } from "../src/settings.js";
import { replayServer, type Received } from "./support/replay-server.js";
import {
  fixturePassphrase,
  fixtureVaultPath,
  recording,
} from "./support/world.js";
import { folder, sckw, walletFile } from "./support/cli.js";

/** A token made up for the tests. Its first four characters are found nowhere else in what the program prints. */
const token = "ZQ7k-fake-koios-token-0123456789";

const address =
  "addr_test1vzswt08580yuq89mf0zkgdy8g23ex25zaxuv0h68e4mmhxgs248vm";

const lines = (text: string): string[] =>
  text.split("\n").filter((l) => l !== "");

/** A folder holding the wallet settings, the settings file with the given keys, and a token file with the given content. */
const withToken = (
  url: string,
  keys: Record<string, unknown>,
  files: Record<string, string> = { "koios.token": `  ${token}\n` },
): string =>
  folder({
    "singular.json": { "koios-url": url, "network-magic": 1, ...keys },
    "sckw.json": walletFile(),
    ...files,
  });

const bearer = `Bearer ${token}`;

const everyRequestCarries = (received: Received[], header: string): void => {
  assert.ok(received.length > 0, "the provider was never asked");
  for (const r of received)
    assert.equal(
      r.authorization,
      header,
      `${r.method} ${r.path} did not carry the token`,
    );
};

const payRequest = [
  "pay",
  "--passphrase-fd",
  "3",
  "--to",
  address,
  "--amount",
  // more than the wallet holds: the program reads the chain, plans, and refuses before asking anyone to sign
  "900000000000",
];

const vaultSettings = { vault: fixtureVaultPath };

// -- token-setting-sources ---------------------------------------------------------------------------------------

test("the key koios-token-file of singular.json gives the token, which every request of balance carries, trimmed of white space", async () => {
  const server = await replayServer(recording, { requireToken: token });
  try {
    const dir = withToken(server.url, { "koios-token-file": "koios.token" });
    const run = await sckw(["balance"], { cwd: dir });
    assert.equal(run.status, 0, run.stderr);
    everyRequestCarries(server.received, bearer);
  } finally {
    await server.close();
  }
});

test("the flag --koios-token-file gives the token, and a relative path is taken from the folder the command runs from", async () => {
  const server = await replayServer(recording, { requireToken: token });
  try {
    const dir = withToken(server.url, {}, {});
    mkdirSync(join(dir, "secrets"));
    writeFileSync(join(dir, "secrets", "koios.token"), `${token}\n`);
    const run = await sckw(
      ["balance", "--koios-token-file", "secrets/koios.token"],
      { cwd: dir },
    );
    assert.equal(run.status, 0, run.stderr);
    everyRequestCarries(server.received, bearer);
  } finally {
    await server.close();
  }
});

test("the variable SINGULAR_KOIOS_TOKEN_FILE gives the token", async () => {
  const server = await replayServer(recording, { requireToken: token });
  try {
    const dir = withToken(server.url, {});
    const run = await sckw(["balance"], {
      cwd: dir,
      env: { SINGULAR_KOIOS_TOKEN_FILE: "koios.token" },
    });
    assert.equal(run.status, 0, run.stderr);
    everyRequestCarries(server.received, bearer);
  } finally {
    await server.close();
  }
});

test("a flag beats the variable, and the variable beats the key, for the token file", async () => {
  const tokens = {
    flag: "ZQ7k-token-of-the-flag-0123456789abc",
    variable: "ZQ7k-token-of-the-variable-0123456789",
    key: "ZQ7k-token-of-the-key-0123456789abcde",
  };
  const servers = {
    flag: await replayServer(recording, { requireToken: tokens.flag }),
    variable: await replayServer(recording, { requireToken: tokens.variable }),
    key: await replayServer(recording, { requireToken: tokens.key }),
  };
  try {
    const files = {
      "flag.token": tokens.flag,
      "variable.token": tokens.variable,
      "key.token": tokens.key,
    };
    const dir = (url: string) =>
      withToken(url, { "koios-token-file": "key.token" }, files);
    const byFlag = await sckw(
      [
        "balance",
        "--koios-url",
        servers.flag.url,
        "--koios-token-file",
        "flag.token",
      ],
      {
        cwd: dir(servers.flag.url),
        env: { SINGULAR_KOIOS_TOKEN_FILE: "variable.token" },
      },
    );
    assert.equal(byFlag.status, 0, byFlag.stderr);
    const byVariable = await sckw(
      ["balance", "--koios-url", servers.variable.url],
      {
        cwd: dir(servers.variable.url),
        env: { SINGULAR_KOIOS_TOKEN_FILE: "variable.token" },
      },
    );
    assert.equal(byVariable.status, 0, byVariable.stderr);
    const byKey = await sckw(["balance", "--koios-url", servers.key.url], {
      cwd: dir(servers.key.url),
    });
    assert.equal(byKey.status, 0, byKey.stderr);
    for (const [name, server] of Object.entries(servers))
      everyRequestCarries(
        server.received,
        `Bearer ${tokens[name as keyof typeof tokens]}`,
      );
  } finally {
    await Promise.all(Object.values(servers).map((s) => s.close()));
  }
});

test("balance and pay list the setting, with its variable and its key, in their help; kel does not", async () => {
  const dir = folder();
  for (const command of ["balance", "pay"]) {
    const { status, stdout } = await sckw([command, "--help"], { cwd: dir });
    assert.equal(status, 0);
    assert.match(stdout, /--koios-token-file FILE/);
    assert.match(stdout, /SINGULAR_KOIOS_TOKEN_FILE/);
    assert.match(stdout, /"koios-token-file" of singular\.json/);
  }
  const kel = await sckw(["kel", "--help"], { cwd: dir });
  assert.doesNotMatch(kel.stdout, /koios-token-file/);
});

// -- token-sent-on-every-request ---------------------------------------------------------------------------------

test("pay reads the chain with the token on every request", async () => {
  const server = await replayServer(recording, { requireToken: token });
  try {
    const dir = withToken(server.url, vaultSettings);
    const run = await sckw(
      [...payRequest, "--koios-token-file", "koios.token"],
      {
        cwd: dir,
        passphrase: fixturePassphrase,
      },
    );
    // the wallet cannot cover the amount: the refusal comes from the plan, which needed every read to answer
    assert.equal(run.status, 1, run.stderr);
    assert.doesNotMatch(run.stderr, /answered 401/);
    everyRequestCarries(server.received, bearer);
    assert.ok(
      server.received.some((r) => r.method === "POST"),
      "no POST was sent",
    );
  } finally {
    await server.close();
  }
});

/** One call of each operation of the chain, with the request it must send: reads, evaluation and submission. */
const operations: {
  name: string;
  method: string;
  path: RegExp;
  binary: boolean;
  call: (chain: ReturnType<typeof koios>) => Promise<unknown>;
}[] = [
  {
    name: "tip",
    method: "GET",
    path: /^\/tip$/,
    binary: false,
    call: (c) => c.tip(),
  },
  {
    name: "parameters",
    method: "GET",
    path: /^\/epoch_params/,
    binary: false,
    call: (c) => c.parameters(),
  },
  {
    name: "outputsAt",
    method: "POST",
    path: /^\/address_utxos$/,
    binary: false,
    call: (c) => c.outputsAt(address),
  },
  {
    name: "holdersOf",
    method: "POST",
    path: /^\/asset_utxos$/,
    binary: false,
    call: (c) => c.holdersOf("00".repeat(28), "00"),
  },
  {
    name: "holdersOfPolicy",
    method: "GET",
    path: /^\/policy_asset_list\?_asset_policy=/,
    binary: false,
    call: (c) => c.holdersOfPolicy("00".repeat(28)),
  },
  {
    name: "evaluate",
    method: "POST",
    path: /^\/ogmios$/,
    binary: false,
    call: (c) => c.evaluate("84a400"),
  },
  {
    name: "submit",
    method: "POST",
    path: /^\/submittx$/,
    binary: true,
    call: (c) => c.submit("84a400"),
  },
  {
    name: "confirmations",
    method: "POST",
    path: /^\/tx_status$/,
    binary: false,
    call: (c) => c.confirmations("00".repeat(32)),
  },
];

const callAll = async (chain: ReturnType<typeof koios>): Promise<void> => {
  for (const operation of operations)
    // the recording knows none of these requests: what matters is what arrived, not how it was answered
    await operation.call(chain).catch(() => undefined);
};

test("every operation of the chain — reads, evaluation, and the binary submission — sends the token when the transport has one", async () => {
  const server = await replayServer(recording, { requireToken: token });
  try {
    await callAll(koios(httpTransport(server.url, token)));
    assert.equal(server.received.length, operations.length);
    operations.forEach((operation, i) => {
      const request = server.received[i]!;
      assert.equal(request.method, operation.method, operation.name);
      assert.match(request.path, operation.path, operation.name);
      assert.equal(request.binary, operation.binary, operation.name);
      assert.equal(request.authorization, bearer, operation.name);
    });
    assert.ok(
      operations.some((o) => o.binary) && operations.some((o) => !o.binary),
      "both body kinds must be exercised",
    );
  } finally {
    await server.close();
  }
});

test("the provider refuses what the transport sends without a token: the fake provider can say no", async () => {
  const server = await replayServer(recording, { requireToken: token });
  try {
    const chain = koios(httpTransport(server.url));
    for (const operation of operations)
      await assert.rejects(operation.call(chain), /answered 401/);
    assert.equal(server.received.length, operations.length);
    for (const r of server.received) assert.equal(r.authorization, undefined);
  } finally {
    await server.close();
  }
});

// -- no-setting-no-header ----------------------------------------------------------------------------------------

test("without the setting no request of balance or pay carries an Authorization header", async () => {
  const server = await replayServer(recording);
  try {
    const dir = withToken(server.url, {}, { "koios.token": token });
    const balance = await sckw(["balance"], { cwd: dir });
    assert.equal(balance.status, 0, balance.stderr);
    const afterBalance = server.received.length;
    const payDir = withToken(server.url, vaultSettings, {
      "koios.token": token,
    });
    const pay = await sckw(payRequest, {
      cwd: payDir,
      passphrase: fixturePassphrase,
    });
    assert.equal(pay.status, 1, pay.stderr);
    assert.ok(server.received.length > afterBalance, "pay asked nothing");
    for (const r of server.received)
      assert.equal(r.authorization, undefined, `${r.method} ${r.path}`);
  } finally {
    await server.close();
  }
});

test("a provider that wants a token refuses balance when the setting is absent", async () => {
  const server = await replayServer(recording, { requireToken: token });
  try {
    const dir = withToken(server.url, {}, { "koios.token": token });
    const run = await sckw(["balance"], { cwd: dir });
    assert.equal(run.status, 1);
    assert.match(run.stderr, /answered 401/);
    assert.ok(server.received.length > 0);
    for (const r of server.received) assert.equal(r.authorization, undefined);
  } finally {
    await server.close();
  }
});

// -- bad-token-file-refused-before-any-request -------------------------------------------------------------------

const filler = "a".repeat(20);

const badFiles: {
  name: string;
  /** What the token file holds, or `undefined` when there is none, or `"directory"`. */
  content: string | undefined | "directory";
  reason: RegExp;
}[] = [
  { name: "missing", content: undefined, reason: /cannot be read/ },
  { name: "a folder", content: "directory", reason: /cannot be read/ },
  { name: "empty", content: "", reason: /is empty/ },
  { name: "only white space", content: " \n\t \r\n", reason: /is empty/ },
  {
    name: "shorter than 32 characters",
    content: `SECRETONE${"a".repeat(21)}\n`,
    reason: /shorter than 32 characters/,
  },
  {
    name: "hexadecimal digits only",
    content: "0123456789abcdef".repeat(2),
    reason: /hexadecimal digits only/,
  },
  {
    name: "white space inside",
    content: `SECRETONE${filler} SECRETTWO${filler}\n`,
    reason: /letters, digits/,
  },
  {
    name: "a tab inside",
    content: `SECRETONE${filler}\tSECRETTWO${filler}`,
    reason: /letters, digits/,
  },
  {
    name: "two lines",
    content: `SECRETONE${filler}\nSECRETTWO${filler}\n`,
    reason: /letters, digits/,
  },
  {
    name: "a control character inside",
    content: `SECRETONE${filler}\u0001SECRETTWO${filler}`,
    reason: /letters, digits/,
  },
  {
    name: "a character outside the alphabet",
    content: `SECRETONE${filler}€SECRETTWO${filler}`,
    reason: /letters, digits/,
  },
  {
    name: "padding before the end",
    content: `SECRETONE${filler}=SECRETTWO${filler}`,
    reason: /letters, digits/,
  },
];

const secretParts = ["SECRETONE", "SECRETTWO", "0123456789abcdef"];

const prepare = (url: string, content: string | undefined | "directory") => {
  const dir = withToken(url, {}, {});
  if (content === "directory") mkdirSync(join(dir, "bad.token"));
  else if (content !== undefined)
    writeFileSync(join(dir, "bad.token"), content);
  return dir;
};

for (const bad of badFiles)
  test(`a token file that is ${bad.name} is refused in one line naming the file and the reason, before any request`, async () => {
    const server = await replayServer(recording, { requireToken: token });
    try {
      const dir = prepare(server.url, bad.content);
      const run = await sckw(["balance", "--koios-token-file", "bad.token"], {
        cwd: dir,
      });
      assert.equal(run.status, 1, run.stderr);
      assert.equal(run.stdout, "");
      const refusal = lines(run.stderr);
      assert.equal(refusal.length, 1, run.stderr);
      assert.match(refusal[0]!, /bad\.token/);
      assert.match(refusal[0]!, bad.reason);
      for (const part of secretParts)
        assert.ok(
          !(run.stdout + run.stderr).includes(part),
          `the refusal repeats the file's content: ${run.stderr}`,
        );
      assert.deepEqual(server.received, []);
    } finally {
      await server.close();
    }
  });

test("a bad token file is refused whichever way it is given: flag, variable or key", async () => {
  const server = await replayServer(recording, { requireToken: token });
  try {
    const dir = withToken(server.url, { "koios-token-file": "no-such.token" });
    const byKey = await sckw(["balance"], { cwd: dir });
    const byVariable = await sckw(["balance"], {
      cwd: withToken(server.url, {}),
      env: { SINGULAR_KOIOS_TOKEN_FILE: "no-such.token" },
    });
    const byFlag = await sckw(
      ["balance", "--koios-token-file", "no-such.token"],
      { cwd: withToken(server.url, {}) },
    );
    for (const run of [byKey, byVariable, byFlag]) {
      assert.equal(run.status, 1, run.stderr);
      assert.match(run.stderr, /no-such\.token/);
      assert.match(run.stderr, /cannot be read/);
    }
    assert.deepEqual(server.received, []);
  } finally {
    await server.close();
  }
});

test("pay refuses a bad token file before the vault is opened and before the chain is asked", async () => {
  const server = await replayServer(recording, { requireToken: token });
  try {
    const dir = withToken(
      server.url,
      { ...vaultSettings, "koios-token-file": "empty.token" },
      { "empty.token": "\n" },
    );
    // a wrong passphrase: were the vault opened first, the refusal would be about the vault
    const run = await sckw(payRequest, { cwd: dir, passphrase: "not it" });
    assert.equal(run.status, 1, run.stderr);
    assert.equal(lines(run.stderr).length, 1, run.stderr);
    assert.match(run.stderr, /empty\.token/);
    assert.match(run.stderr, /is empty/);
    assert.doesNotMatch(run.stderr, /vault/);
    assert.deepEqual(server.received, []);
  } finally {
    await server.close();
  }
});

// -- token-never-surfaced ----------------------------------------------------------------------------------------

const surfaced = (output: string, secret: string): string[] =>
  [
    secret,
    JSON.stringify(secret).slice(1, -1),
    secret.slice(0, 4),
    `Bearer ${secret}`,
  ].filter((form) => output.includes(form));

test("the token is not printed by a successful balance", async () => {
  const server = await replayServer(recording, { requireToken: token });
  try {
    const dir = withToken(server.url, { "koios-token-file": "koios.token" });
    const run = await sckw(["balance"], { cwd: dir });
    assert.equal(run.status, 0, run.stderr);
    assert.deepEqual(surfaced(run.stdout + run.stderr, token), []);
  } finally {
    await server.close();
  }
});

for (const { name, json, padding } of [
  { name: "plain text", json: false, padding: 0 },
  {
    name: "plain text cut inside the token by the length of the report",
    json: false,
    // the report keeps 200 characters of the answer: 189 and "Bearer " leave the first four of the token inside
    padding: 189,
  },
  { name: "JSON", json: true, padding: 0 },
  {
    name: "JSON cut inside the token by the length of the report",
    json: true,
    // the answer opens with {"error":{"message":" (21 characters), then the padding and "Bearer ": the token starts at 196
    padding: 168,
  },
]) {
  test(`a provider that echoes the token back as ${name} does not make balance print it`, async () => {
    const server = await replayServer(recording, {
      echo: { padding, json },
    });
    try {
      const dir = withToken(server.url, { "koios-token-file": "koios.token" });
      const run = await sckw(["balance"], { cwd: dir });
      assert.equal(run.status, 1, run.stderr);
      // the control: the provider did quote the token, and the program does report what the provider answered
      assert.ok(server.echoed() > 0, "the provider was never sent the token");
      assert.equal(server.received[0]!.authorization, bearer);
      assert.match(run.stderr, /answered 500/);
      assert.deepEqual(surfaced(run.stdout + run.stderr, token), []);
    } finally {
      await server.close();
    }
  });
}

test("a provider that echoes the token back does not make pay print it", async () => {
  const server = await replayServer(recording, {
    echo: { padding: 189, json: false },
  });
  try {
    const dir = withToken(server.url, {
      ...vaultSettings,
      "koios-token-file": "koios.token",
    });
    const run = await sckw(payRequest, {
      cwd: dir,
      passphrase: fixturePassphrase,
    });
    assert.equal(run.status, 1, run.stderr);
    assert.ok(server.echoed() > 0, "the provider was never sent the token");
    assert.match(run.stderr, /answered 500/);
    assert.deepEqual(surfaced(run.stdout + run.stderr, token), []);
  } finally {
    await server.close();
  }
});

// -- guide-lists-token-setting -----------------------------------------------------------------------------------

test("the user guide lists the token setting: its flag, its variable and its key", () => {
  const guide = readFileSync(
    new URL("../../../docs/user-guide.md", import.meta.url),
    "utf8",
  );
  // the quoted help blocks list every setting and are checked against the program elsewhere: the prose is what is read here
  const prose = guide.replace(/```text\n[\s\S]*?\n```/g, "");
  assert.match(prose, /SINGULAR_KOIOS_TOKEN_FILE/);
  assert.match(prose, /koios-token-file/);
});

// -- the program reads what the provider says as it is said -------------------------------------------------------

test("a token with = padding is accepted, and goes out whole", async () => {
  const padded = `${token}==`;
  const server = await replayServer(recording, { requireToken: padded });
  try {
    const dir = withToken(
      server.url,
      { "koios-token-file": "koios.token" },
      { "koios.token": `${padded}\n` },
    );
    const run = await sckw(["balance"], { cwd: dir });
    assert.equal(run.status, 0, run.stderr);
    everyRequestCarries(server.received, `Bearer ${padded}`);
  } finally {
    await server.close();
  }
});

/** The recorded answers with the token written into data the program decodes and prints: the name of an asset. */
const recordingWithToken = (): typeof recording => {
  const copy = structuredClone(recording);
  const entry = copy.entries.find((e) => e.request.path === "/address_utxos")!;
  const rows = entry.response.body as { asset_list?: unknown }[];
  rows[0]!.asset_list = [
    { policy_id: "aa".repeat(28), asset_name: token, quantity: "1" },
  ];
  return copy;
};

test("removing the token from what is written does not change what is read: an answer holding the token's characters gives the same balance with and without the setting", async () => {
  const served = recordingWithToken();
  const without = await replayServer(served);
  const withSetting = await replayServer(served, { requireToken: token });
  try {
    const plain = await sckw(["balance"], {
      cwd: withToken(without.url, {}, {}),
    });
    const keyed = await sckw(["balance"], {
      cwd: withToken(withSetting.url, { "koios-token-file": "koios.token" }),
    });
    assert.equal(plain.status, 0, plain.stderr);
    assert.equal(keyed.status, 0, keyed.stderr);
    // the control: the answer does hold the token, and without the setting the program prints it as it reads it
    assert.ok(plain.stdout.includes(token), plain.stdout);
    // the output differs in the place of the token and nowhere else
    assert.equal(
      keyed.stdout.replaceAll("[token removed]", token),
      plain.stdout,
    );
    assert.deepEqual(surfaced(keyed.stdout + keyed.stderr, token), []);
  } finally {
    await Promise.all([without.close(), withSetting.close()]);
  }
});

test("the text a refusal reports of the provider's answer has the token taken out before it is cut, and the evaluation reason too", async () => {
  const server = await replayServer(recording, {
    echo: { padding: 0, json: true, status: 200 },
  });
  try {
    const sent = httpTransport(server.url, token);
    // the control: unscrubbed, the reason does quote the token
    const raw = await koios(sent).evaluate("84a400");
    assert.ok(
      !raw.ok && raw.reason.includes(token),
      "the provider did not quote the token",
    );
    const scrubbed = await koios(sent, (text) =>
      removeToken(text, token),
    ).evaluate("84a400");
    assert.ok(!scrubbed.ok);
    assert.deepEqual(surfaced(scrubbed.reason, token), []);
  } finally {
    await server.close();
  }
});
