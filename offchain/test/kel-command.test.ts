import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Link, WalletApi } from "../src/approval.js";
import { runKel } from "../src/kel-command.js";
import { KelRefusal, Refusal, type KelReason } from "../src/refusal.js";
import {
  breaksALine,
  cases,
  concat,
  identifiers,
  lineBreakers,
  recorded,
  same,
  text,
} from "./support/oobi.js";

const oobiUrl = (id: string, host = "http://keria.test:3902") =>
  `${host}/oobi/${id}/agent/${identifiers.delegatedAgent}`;

const scratch = () => {
  const dir = mkdtempSync(join(tmpdir(), "sckw-kel-"));
  return { dir, out: join(dir, "kel.cesr") };
};

const answering =
  (bytes: Uint8Array, asked: string[] = []) =>
  async (url: string) => {
    asked.push(url);
    return bytes;
  };

const refusedWith = async (reason: KelReason, run: Promise<unknown>) =>
  assert.rejects(
    run,
    (error: unknown) =>
      error instanceof KelRefusal &&
      error.reason === reason &&
      !error.message.includes("\n"),
    reason,
  );

const standIn = (wallet: Promise<WalletApi>, closed: string[] = []): Link => ({
  address: "bJJhMMCdNooRBkpteNraheAh9gBdTvTE1u",
  wallet,
  close: () => void closed.push("closed"),
});

const walletGiving = (id: string, oobi?: string): WalletApi => ({
  experimental: {
    getKeriIdentifier: async () => (oobi === undefined ? { id } : { id, oobi }),
    signKeri: async () => {
      throw new Error("a key event log is not signed");
    },
  },
});

const options = (
  out: string,
  more: Partial<Parameters<typeof runKel>[0]> = {},
) => ({
  fetch: answering(new Uint8Array()),
  out,
  timeoutSeconds: 5,
  report: () => {},
  showQr: async () => "[qr]",
  ...more,
});

for (const { answer, identifier, accepted } of cases) {
  test(`--oobi: one GET of the URL, and the file written is the accepted file (${answer})`, async () => {
    const { dir, out } = scratch();
    const asked: string[] = [];
    const url = oobiUrl(identifier);
    await runKel(
      options(out, { oobi: url, fetch: answering(recorded(answer), asked) }),
    );
    assert.deepEqual(asked, [url]);
    assert.ok(same(new Uint8Array(readFileSync(out)), recorded(accepted)));
    assert.deepEqual(readdirSync(dir), ["kel.cesr"]);
  });
}

test("a refusal writes nothing: the file that was at --out stays as it was, and no other file appears", async () => {
  const stream = recorded("agent-oobi.cesr");
  const cuts: [KelReason, string, Uint8Array][] = [
    ["no-inception", identifiers.group, stream],
    ["delegated", identifiers.delegatedAgent, stream],
    ["unframeable-stream", identifiers.agent, stream.slice(0, 700)],
    ["unframeable-stream", identifiers.agent, concat(stream, text("x"))],
  ];
  for (const [reason, id, bytes] of cuts) {
    const { dir, out } = scratch();
    writeFileSync(out, "the file that was here");
    await refusedWith(
      reason,
      runKel(options(out, { oobi: oobiUrl(id), fetch: answering(bytes) })),
    );
    assert.equal(readFileSync(out, "utf8"), "the file that was here", reason);
    assert.deepEqual(readdirSync(dir), ["kel.cesr"], reason);
  }
  const { dir, out } = scratch();
  await refusedWith(
    "no-inception",
    runKel(
      options(out, {
        oobi: oobiUrl(identifiers.group),
        fetch: answering(stream),
      }),
    ),
  );
  assert.deepEqual(readdirSync(dir), []);
});

test("an answer out of sequence is refused and writes nothing", async () => {
  const { dir, out } = scratch();
  const answer = recorded("agent-oobi-sn1.cesr");
  const edited = answer.slice();
  const at = new TextDecoder().decode(answer).indexOf('"s":"1"');
  edited[at + 5] = "3".charCodeAt(0);
  await refusedWith(
    "out-of-sequence",
    runKel(
      options(out, {
        oobi: oobiUrl(identifiers.agent),
        fetch: answering(edited),
      }),
    ),
  );
  assert.deepEqual(readdirSync(dir), []);
});

test("a fetch that fails, in any way, is refused fetch-failed naming the URL, and writes nothing", async () => {
  const { dir, out } = scratch();
  const url = oobiUrl(identifiers.agent);
  const failing = async () => {
    throw new Error("connect ECONNREFUSED 127.0.0.1:3902");
  };
  await assert.rejects(
    runKel(options(out, { oobi: url, fetch: failing })),
    (error: unknown) =>
      error instanceof KelRefusal &&
      error.reason === "fetch-failed" &&
      error.message.includes(url) &&
      !error.message.includes("\n"),
  );
  assert.deepEqual(readdirSync(dir), []);
});

test("an --oobi that names no identifier is refused no-oobi-url, before anything is fetched", async () => {
  const { out } = scratch();
  const asked: string[] = [];
  await refusedWith(
    "no-oobi-url",
    runKel(
      options(out, {
        oobi: "http://keria.test:3902/",
        fetch: answering(new Uint8Array(), asked),
      }),
    ),
  );
  assert.deepEqual(asked, []);
});

test("without --oobi the wallet app is asked, the link is shown, and the URL it gives is fetched and cut", async () => {
  const { out } = scratch();
  const asked: string[] = [];
  const closed: string[] = [];
  const said: string[] = [];
  const url = oobiUrl(identifiers.agent);
  await runKel(
    options(out, {
      fetch: answering(recorded("agent-oobi.cesr"), asked),
      report: (line) => said.push(line),
      openLink: async () =>
        standIn(Promise.resolve(walletGiving(identifiers.agent, url)), closed),
    }),
  );
  assert.deepEqual(asked, [url]);
  assert.deepEqual(closed, ["closed"]);
  assert.ok(
    said.some((l) => l.includes("bJJhMMCdNooRBkpteNraheAh9gBdTvTE1u")),
    "the link was not shown",
  );
  assert.ok(said.includes("[qr]"), "the QR code was not shown");
  assert.ok(
    same(
      new Uint8Array(readFileSync(out)),
      recorded(`${identifiers.agent}-kel.cesr`),
    ),
  );
});

test("with --oobi the wallet app is never opened", async () => {
  const { out } = scratch();
  const opened: string[] = [];
  await runKel(
    options(out, {
      oobi: oobiUrl(identifiers.agent),
      fetch: answering(recorded("agent-oobi.cesr")),
      openLink: async () => {
        opened.push("opened");
        return standIn(new Promise(() => {}));
      },
    }),
  );
  assert.deepEqual(opened, []);
});

test("a wallet app that gives no OOBI URL is refused no-oobi-url, nothing is fetched, the link is closed", async () => {
  const { dir, out } = scratch();
  const asked: string[] = [];
  const closed: string[] = [];
  await refusedWith(
    "no-oobi-url",
    runKel(
      options(out, {
        fetch: answering(recorded("agent-oobi.cesr"), asked),
        openLink: async () =>
          standIn(Promise.resolve(walletGiving(identifiers.agent)), closed),
      }),
    ),
  );
  assert.deepEqual(asked, []);
  assert.deepEqual(closed, ["closed"]);
  assert.deepEqual(readdirSync(dir), []);
});

test("a wallet app whose identifier is not the one the URL names is refused identifier-mismatch naming both, nothing is fetched", async () => {
  const { dir, out } = scratch();
  const asked: string[] = [];
  const closed: string[] = [];
  await assert.rejects(
    runKel(
      options(out, {
        fetch: answering(recorded("agent-oobi.cesr"), asked),
        openLink: async () =>
          standIn(
            Promise.resolve(
              walletGiving(identifiers.group, oobiUrl(identifiers.agent)),
            ),
            closed,
          ),
      }),
    ),
    (error: unknown) =>
      error instanceof KelRefusal &&
      error.reason === "identifier-mismatch" &&
      error.message.includes(identifiers.group.slice(0, 8)) &&
      error.message.includes(identifiers.agent.slice(0, 8)) &&
      !error.message.includes("\n"),
  );
  assert.deepEqual(asked, []);
  assert.deepEqual(closed, ["closed"]);
  assert.deepEqual(readdirSync(dir), []);
});

test("a wallet app that never connects is refused when the time is up, and the link is closed", async () => {
  const { out } = scratch();
  const closed: string[] = [];
  const started = Date.now();
  await assert.rejects(
    runKel(
      options(out, {
        timeoutSeconds: 0.05,
        openLink: async () => standIn(new Promise(() => {}), closed),
      }),
    ),
    (error: unknown) =>
      error instanceof Refusal &&
      !(error instanceof KelRefusal) &&
      /did not .* within 0\.05 seconds/.test(error.message),
  );
  assert.deepEqual(closed, ["closed"]);
  // 0.05 seconds were given: a wait that ran on for seconds did not keep to the time
  assert.ok(Date.now() - started < 5000, `took ${Date.now() - started} ms`);
});

/** A disk that fills up: it takes the first half of what it is given, at the path it is given, then fails. */
const fullDisk =
  (written: string[] = []) =>
  (file: string, bytes: Uint8Array) => {
    written.push(file);
    writeFileSync(file, bytes.subarray(0, Math.floor(bytes.length / 2)));
    throw new Error("ENOSPC: no space left on device");
  };

test("a failure while writing is a refusal, and the file that was at --out is as it was, with no partial file left", async () => {
  const { dir, out } = scratch();
  writeFileSync(out, "the file that was here");
  const written: string[] = [];
  await assert.rejects(
    runKel(
      options(out, {
        oobi: oobiUrl(identifiers.agent),
        fetch: answering(recorded("agent-oobi.cesr")),
        writeFile: fullDisk(written),
      }),
    ),
    (error: unknown) =>
      error instanceof Refusal &&
      !(error instanceof KelRefusal) &&
      error.message.includes(out) &&
      !error.message.includes("\n"),
  );
  assert.ok(written.length > 0, "the failing disk was never written to");
  assert.equal(readFileSync(out, "utf8"), "the file that was here");
  assert.deepEqual(readdirSync(dir), ["kel.cesr"]);
});

test("a failure while writing with nothing at --out leaves nothing", async () => {
  const { dir, out } = scratch();
  await assert.rejects(
    runKel(
      options(out, {
        oobi: oobiUrl(identifiers.agent),
        fetch: answering(recorded("agent-oobi.cesr")),
        writeFile: fullDisk(),
      }),
    ),
    Refusal,
  );
  assert.deepEqual(readdirSync(dir), []);
});

test("a writer that works gives the whole file at --out, and no other file stays", async () => {
  const { dir, out } = scratch();
  writeFileSync(out, "x".repeat(100_000));
  const written: Uint8Array[] = [];
  await runKel(
    options(out, {
      oobi: oobiUrl(identifiers.agent),
      fetch: answering(recorded("agent-oobi.cesr")),
      writeFile: (file, bytes) => {
        written.push(bytes);
        writeFileSync(file, bytes);
      },
    }),
  );
  assert.equal(written.length, 1);
  assert.ok(
    same(
      new Uint8Array(readFileSync(out)),
      recorded(`${identifiers.agent}-kel.cesr`),
    ),
  );
  assert.deepEqual(readdirSync(dir), ["kel.cesr"]);
});

test("a wallet app whose identifier holds a line break is refused identifier-mismatch on one line", async () => {
  const { out } = scratch();
  for (const breaker of lineBreakers.slice(0, 3)) {
    await assert.rejects(
      runKel(
        options(out, {
          fetch: answering(recorded("agent-oobi.cesr")),
          openLink: async () =>
            standIn(
              Promise.resolve(
                walletGiving(`E${breaker}forged`, oobiUrl(identifiers.agent)),
              ),
            ),
        }),
      ),
      (error: unknown) =>
        error instanceof KelRefusal &&
        error.reason === "identifier-mismatch" &&
        !breaksALine.test(error.message),
      JSON.stringify(breaker),
    );
  }
});

test("a fetch that fails with text of several lines, or with nothing at all, is refused fetch-failed on one line", async () => {
  const { out } = scratch();
  const url = oobiUrl(identifiers.agent);
  const failures: unknown[] = [
    new Error("first\r\nsecond"),
    new Error("first\rsecond"),
    Object.assign(new Error("fetch failed"), {
      cause: new Error("ECONNREFUSED\r127.0.0.1"),
    }),
    null,
    undefined,
    "a plain string\nof two lines",
  ];
  for (const failure of failures) {
    await assert.rejects(
      runKel(
        options(out, {
          oobi: url,
          fetch: async () => {
            throw failure;
          },
        }),
      ),
      (error: unknown) =>
        error instanceof KelRefusal &&
        error.reason === "fetch-failed" &&
        error.message.includes(url) &&
        !breaksALine.test(error.message),
      String(failure),
    );
  }
});

test("a file that cannot be written is refused on one line even when the system's words hold a line break", async () => {
  const { out } = scratch();
  await assert.rejects(
    runKel(
      options(out, {
        oobi: oobiUrl(identifiers.agent),
        fetch: answering(recorded("agent-oobi.cesr")),
        writeFile: () => {
          throw new Error(
            `ENOSPC${lineBreakers[1]}no space${lineBreakers[4]}left`,
          );
        },
      }),
    ),
    (error: unknown) =>
      error instanceof Refusal && !breaksALine.test(error.message),
  );
});

test("a staging name that is already there is not this run's to remove: the run refuses, and both files stay as they were", async () => {
  const { dir, out } = scratch();
  writeFileSync(out, "the file that was here");
  const inTheWay = `${out}.${process.pid}.partial`;
  writeFileSync(inTheWay, "somebody else's file");
  await assert.rejects(
    runKel(
      options(out, {
        oobi: oobiUrl(identifiers.agent),
        fetch: answering(recorded("agent-oobi.cesr")),
      }),
    ),
    (error: unknown) =>
      error instanceof Refusal && !breaksALine.test(error.message),
  );
  assert.equal(readFileSync(out, "utf8"), "the file that was here");
  assert.equal(readFileSync(inTheWay, "utf8"), "somebody else's file");
  assert.deepEqual(readdirSync(dir).sort(), [
    "kel.cesr",
    `kel.cesr.${process.pid}.partial`,
  ]);
});

test("a write that fails after making the staging file removes that file and only that one", async () => {
  const { dir, out } = scratch();
  writeFileSync(out, "the file that was here");
  writeFileSync(join(dir, "neighbour"), "not ours");
  await assert.rejects(
    runKel(
      options(out, {
        oobi: oobiUrl(identifiers.agent),
        fetch: answering(recorded("agent-oobi.cesr")),
        writeFile: fullDisk(),
      }),
    ),
    Refusal,
  );
  assert.deepEqual(readdirSync(dir).sort(), ["kel.cesr", "neighbour"]);
  assert.equal(readFileSync(join(dir, "neighbour"), "utf8"), "not ours");
});
