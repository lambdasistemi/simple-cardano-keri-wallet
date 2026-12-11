import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { folder, sckw } from "./support/cli.js";
import {
  cases,
  closedPort,
  identifiers,
  recorded,
  same,
  serve,
  standInLink,
} from "./support/oobi.js";

const path = (id: string) => `/oobi/${id}/agent/${identifiers.delegatedAgent}`;
const lines = (text: string): string[] =>
  text.split("\n").filter((l) => l !== "");

for (const { answer, identifier, accepted } of cases) {
  test(`sckw kel --oobi writes the file ckeri accepted from ${answer}, byte for byte, with one line on stdout`, async () => {
    const seen: string[] = [];
    const server = await serve(
      { [path(identifier)]: { status: 200, bytes: recorded(answer) } },
      seen,
    );
    try {
      const cwd = folder();
      const run = await sckw(
        [
          "kel",
          "--oobi",
          `${server.origin}${path(identifier)}`,
          "--out",
          "kel.cesr",
        ],
        { cwd },
      );
      assert.equal(run.status, 0, run.stderr);
      assert.equal(run.stderr, "");
      assert.equal(lines(run.stdout).length, 1, run.stdout);
      assert.ok(run.stdout.includes("kel.cesr"));
      assert.ok(
        same(
          new Uint8Array(readFileSync(join(cwd, "kel.cesr"))),
          recorded(accepted),
        ),
      );
      assert.deepEqual(seen, [`GET ${path(identifier)}`]);
    } finally {
      await server.close();
    }
  });
}

/** A refusal is one line on stderr, status 1, nothing on stdout, and the file at --out as it was. */
const refusal = async (
  reason: string,
  oobi: (origin: string) => string,
  routes: Record<string, { status: number; bytes: Uint8Array }>,
) => {
  const real = await serve(routes);
  try {
    const cwd = folder({ "kel.cesr": "the file that was here" });
    const run = await sckw(
      ["kel", "--oobi", oobi(real.origin), "--out", "kel.cesr"],
      { cwd },
    );
    assert.equal(run.status, 1, run.stderr);
    assert.equal(run.stdout, "");
    assert.equal(lines(run.stderr).length, 1, run.stderr);
    assert.match(run.stderr, new RegExp(`^sckw kel: ${reason}: `));
    assert.equal(
      readFileSync(join(cwd, "kel.cesr"), "utf8"),
      "the file that was here",
    );
    assert.deepEqual(readdirSync(cwd), ["kel.cesr"]);
    const fresh = folder();
    const again = await sckw(
      ["kel", "--oobi", oobi(real.origin), "--out", "kel.cesr"],
      { cwd: fresh },
    );
    assert.equal(again.status, 1);
    assert.deepEqual(readdirSync(fresh), []);
  } finally {
    await real.close();
  }
};

const answerOf = (
  name: string,
  edit: (b: Uint8Array) => Uint8Array = (b) => b,
) => ({
  status: 200,
  bytes: edit(recorded(name)),
});

test("sckw kel refuses no-inception", () =>
  refusal("no-inception", (o) => `${o}${path(identifiers.group)}`, {
    [path(identifiers.group)]: answerOf("agent-oobi.cesr"),
  }));

test("sckw kel refuses delegated", () =>
  refusal("delegated", (o) => `${o}${path(identifiers.delegatedAgent)}`, {
    [path(identifiers.delegatedAgent)]: answerOf("agent-oobi.cesr"),
  }));

test("sckw kel refuses out-of-sequence", () =>
  refusal("out-of-sequence", (o) => `${o}${path(identifiers.agent)}`, {
    [path(identifiers.agent)]: answerOf("agent-oobi-sn1.cesr", (b) => {
      const edited = b.slice();
      edited[new TextDecoder().decode(b).indexOf('"s":"1"') + 5] =
        "4".charCodeAt(0);
      return edited;
    }),
  }));

test("sckw kel refuses unframeable-stream", () =>
  refusal("unframeable-stream", (o) => `${o}${path(identifiers.agent)}`, {
    [path(identifiers.agent)]: answerOf("agent-oobi.cesr", (b) =>
      b.slice(0, b.length - 3),
    ),
  }));

test("sckw kel refuses fetch-failed on a status that is not 200", () =>
  refusal("fetch-failed", (o) => `${o}${path(identifiers.agent)}`, {
    [path(identifiers.agent)]: {
      status: 500,
      bytes: recorded("agent-oobi.cesr"),
    },
  }));

test("sckw kel refuses fetch-failed on an address that is not found", () =>
  refusal("fetch-failed", (o) => `${o}${path(identifiers.agent)}`, {}));

test("sckw kel refuses fetch-failed when nothing listens at the address", async () => {
  const port = await closedPort();
  const cwd = folder({ "kel.cesr": "kept" });
  const run = await sckw(
    [
      "kel",
      "--oobi",
      `http://127.0.0.1:${port}${path(identifiers.agent)}`,
      "--out",
      "kel.cesr",
    ],
    { cwd },
  );
  assert.equal(run.status, 1);
  assert.equal(lines(run.stderr).length, 1, run.stderr);
  assert.match(run.stderr, /^sckw kel: fetch-failed: /);
  assert.equal(readFileSync(join(cwd, "kel.cesr"), "utf8"), "kept");
});

test("sckw kel refuses a URL that names no identifier, without fetching", async () => {
  const cwd = folder();
  const run = await sckw(
    ["kel", "--oobi", "http://127.0.0.1:1/", "--out", "kel.cesr"],
    { cwd },
  );
  assert.equal(run.status, 1);
  assert.match(run.stderr, /^sckw kel: no-oobi-url: /);
  assert.deepEqual(readdirSync(cwd), []);
});

test("sckw kel needs no settings file: it runs in a folder with neither singular.json nor sckw.json", async () => {
  const server = await serve({
    [path(identifiers.agent)]: {
      status: 200,
      bytes: recorded("wit-5642.cesr"),
    },
  });
  try {
    const cwd = folder();
    const run = await sckw(
      [
        "kel",
        "--oobi",
        `${server.origin}${path(identifiers.agent)}`,
        "--out",
        "kel.cesr",
      ],
      { cwd },
    );
    assert.equal(run.status, 0, run.stderr);
  } finally {
    await server.close();
  }
});

test("sckw kel without --out is a usage error that points at the help of the command", async () => {
  const run = await sckw(["kel", "--oobi", "http://127.0.0.1:1/oobi/x"], {
    cwd: folder(),
  });
  assert.equal(run.status, 2);
  assert.match(run.stderr, /--out/);
  assert.match(run.stderr, /sckw kel --help/);
  assert.ok(lines(run.stderr).length <= 3, run.stderr);
});

test("kel --help shows only that command: --oobi, --out and --timeout, each described, the wallet app route, one example", async () => {
  const { status, stdout } = await sckw(["kel", "--help"], { cwd: folder() });
  assert.equal(status, 0);
  assert.match(stdout, /^sckw \d+\.\d+\.\d+ \(commit /);
  for (const flag of ["--oobi", "--out", "--timeout"])
    assert.ok(
      stdout.split("\n").some((l) => l.includes(flag)),
      flag,
    );
  assert.match(stdout, /^\s+sckw kel --oobi http/m);
  assert.match(stdout, /wallet app/);
  for (const other of [
    "--koios-url",
    "--passphrase-fd",
    "--amount",
    "--wallet",
  ])
    assert.doesNotMatch(stdout, new RegExp(other));
});

test("a mistyped kel is refused in a short error that names the command", async () => {
  const { status, stderr } = await sckw(["kle"], { cwd: folder() });
  assert.equal(status, 2);
  assert.match(stderr, /kel/);
});

test("the file written is all-or-nothing: an existing file at --out is replaced whole by a successful run", async () => {
  const server = await serve({
    [path(identifiers.agent)]: {
      status: 200,
      bytes: recorded("agent-oobi.cesr"),
    },
  });
  try {
    const cwd = folder({ "kel.cesr": "x".repeat(100_000) });
    const run = await sckw(
      [
        "kel",
        "--oobi",
        `${server.origin}${path(identifiers.agent)}`,
        "--out",
        "kel.cesr",
      ],
      { cwd },
    );
    assert.equal(run.status, 0, run.stderr);
    assert.ok(
      same(
        new Uint8Array(readFileSync(join(cwd, "kel.cesr"))),
        recorded(`${identifiers.agent}-kel.cesr`),
      ),
    );
    assert.deepEqual(readdirSync(cwd), ["kel.cesr"]);
  } finally {
    await server.close();
  }
});

for (const status of [201, 203, 206]) {
  test(`sckw kel refuses fetch-failed on a status that is ${status}: only 200 is an answer`, () =>
    refusal("fetch-failed", (o) => `${o}${path(identifiers.agent)}`, {
      [path(identifiers.agent)]: {
        status,
        bytes: recorded("agent-oobi.cesr"),
      },
    }));
}

/** The program as a user runs it with no --oobi: the link opened by the program's own wiring, the wallet app a stand-in. */
const throughWalletApp = async (
  wallet: (origin: string) => Record<string, unknown>,
  routes: Record<string, { status: number; bytes: Uint8Array }>,
  existing?: string,
) => {
  const seen: string[] = [];
  const server = await serve(routes, seen);
  try {
    const cwd = folder(existing === undefined ? {} : { "kel.cesr": existing });
    const link = standInLink(wallet(server.origin));
    const run = await sckw(["kel", "--out", "kel.cesr"], { cwd, ...link });
    return { run, cwd, seen };
  } finally {
    await server.close();
  }
};

test("sckw kel with no --oobi shows the link, takes the OOBI URL from the wallet app, and writes the file ckeri accepted", async () => {
  const { run, cwd, seen } = await throughWalletApp(
    (o) => ({ id: identifiers.agent, oobi: `${o}${path(identifiers.agent)}` }),
    {
      [path(identifiers.agent)]: {
        status: 200,
        bytes: recorded("agent-oobi.cesr"),
      },
    },
  );
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stderr, "");
  assert.ok(run.stdout.includes("standin-link-address"), run.stdout);
  assert.equal(
    lines(run.stdout).filter((l) => l.startsWith("wrote ")).length,
    1,
  );
  assert.deepEqual(seen, [`GET ${path(identifiers.agent)}`]);
  assert.ok(
    same(
      new Uint8Array(readFileSync(join(cwd, "kel.cesr"))),
      recorded(`${identifiers.agent}-kel.cesr`),
    ),
  );
});

test("sckw kel with no --oobi refuses no-oobi-url when the wallet app gives none: nothing fetched, the file at --out as it was", async () => {
  const { run, cwd, seen } = await throughWalletApp(
    () => ({ id: identifiers.agent }),
    {},
    "the file that was here",
  );
  assert.equal(run.status, 1, run.stderr);
  assert.equal(lines(run.stderr).length, 1, run.stderr);
  assert.match(run.stderr, /^sckw kel: no-oobi-url: /);
  assert.deepEqual(seen, []);
  assert.equal(
    readFileSync(join(cwd, "kel.cesr"), "utf8"),
    "the file that was here",
  );
  assert.deepEqual(readdirSync(cwd), ["kel.cesr"]);
});

test("sckw kel with no --oobi refuses identifier-mismatch when the wallet app is not the identity its URL names: nothing fetched, the file at --out as it was", async () => {
  const { run, cwd, seen } = await throughWalletApp(
    (o) => ({ id: identifiers.group, oobi: `${o}${path(identifiers.agent)}` }),
    {
      [path(identifiers.agent)]: {
        status: 200,
        bytes: recorded("agent-oobi.cesr"),
      },
    },
    "the file that was here",
  );
  assert.equal(run.status, 1, run.stderr);
  assert.equal(lines(run.stderr).length, 1, run.stderr);
  assert.match(run.stderr, /^sckw kel: identifier-mismatch: /);
  assert.deepEqual(seen, []);
  assert.equal(
    readFileSync(join(cwd, "kel.cesr"), "utf8"),
    "the file that was here",
  );
  assert.deepEqual(readdirSync(cwd), ["kel.cesr"]);
});
