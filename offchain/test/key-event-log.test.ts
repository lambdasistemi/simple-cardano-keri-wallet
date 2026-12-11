import assert from "node:assert/strict";
import { test } from "node:test";
import { frameStream } from "../src/layouts/cesr-stream.js";
import { identifierOfOobi, selectKel } from "../src/layouts/key-event-log.js";
import { KelRefusal, type KelReason } from "../src/refusal.js";
import {
  breaksALine,
  concat,
  event,
  filler,
  group,
  identifiers,
  lineBreakers,
  message,
  recorded,
  same,
  sha256,
  text,
} from "./support/oobi.js";

const refused = (reason: KelReason, run: () => unknown): void =>
  assert.throws(
    run,
    (error: unknown) =>
      error instanceof KelRefusal &&
      error.reason === reason &&
      error.message.startsWith(`${reason}: `) &&
      !error.message.includes("\n"),
    reason,
  );

const A = "EAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
const B = "EBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB";

/** The synthetic log of an identifier: an inception, an interaction, a rotation, an interaction; digests chain by `p`. */
const log = (id: string, length = 4) => {
  const kinds = ["icp", "ixn", "rot", "ixn", "ixn", "rot"];
  const events = [];
  for (let n = 0; n < length; n++)
    events.push(
      event(
        kinds[n]!,
        id,
        n,
        `D${id.slice(1, 6)}${n}`,
        n ? `D${id.slice(1, 6)}${n - 1}` : undefined,
      ),
    );
  return events.map((e, n) => ({
    fields: e,
    bytes: message(e, group(filler(3 + n)), group(filler(1))),
  }));
};
const stream = (...parts: Uint8Array[]): Uint8Array => concat(...parts);
const select = (bytes: Uint8Array, id: string): Uint8Array =>
  selectKel(frameStream(bytes), id);

test("the kept events are the identifier's icp, ixn and rot with their own attachments, in stream order, and nothing else", () => {
  const mine = log(A, 5);
  const theirs = log(B, 3);
  const noise = [
    message({ t: "rpy", r: "/loc/scheme", a: { eid: A } }, group(filler(2))),
    message({ t: "qry", i: A }, group(filler(2))),
    message({ t: "vcp", i: A, s: "0", d: "X" }, group(filler(2))),
    message({ t: "exn", i: A, d: "Y" }),
  ];
  const mixed = stream(
    noise[0]!,
    mine[0]!.bytes,
    theirs[0]!.bytes,
    noise[1]!,
    mine[1]!.bytes,
    theirs[1]!.bytes,
    mine[2]!.bytes,
    noise[2]!,
    mine[3]!.bytes,
    theirs[2]!.bytes,
    noise[3]!,
    mine[4]!.bytes,
  );
  const kept = select(mixed, A);
  assert.ok(same(kept, concat(...mine.map((m) => m.bytes))));
  assert.ok(same(select(mixed, B), concat(...theirs.map((m) => m.bytes))));
});

test("the kept file starts with the inception and holds one event per sequence number", () => {
  const mine = log(A, 6);
  const kept = frameStream(select(stream(...mine.map((m) => m.bytes)), A));
  assert.deepEqual(
    kept.map((m) => [m.t, m.s]),
    [
      ["icp", "0"],
      ["ixn", "1"],
      ["rot", "2"],
      ["ixn", "3"],
      ["ixn", "4"],
      ["rot", "5"],
    ],
  );
});

test("sequence numbers are hexadecimal: the eleventh event of a log is s a", () => {
  const events = [];
  let previous: string | undefined;
  for (let n = 0; n < 12; n++) {
    const e = event(n ? "ixn" : "icp", A, n, `D${n}`, previous);
    previous = `D${n}`;
    events.push(message(e, group(filler(1))));
  }
  assert.equal(
    select(stream(...events), A).length,
    events.reduce((n, e) => n + e.length, 0),
  );
});

test("a log of the named identifier is selected whichever other identifiers the answer holds", () => {
  const ids = [identifiers.agent, identifiers.group, identifiers.controller];
  const kels = ids.map((id, n) => log(id, 2 + n));
  const all = stream(...kels.flatMap((k) => k.map((m) => m.bytes)));
  for (const [n, id] of ids.entries())
    assert.ok(
      same(select(all, id), concat(...kels[n]!.map((m) => m.bytes))),
      id,
    );
});

test("an answer with no inception for the identifier is refused no-inception", () => {
  const agent = recorded("agent-oobi.cesr");
  refused("no-inception", () => select(agent, identifiers.group));
  refused("no-inception", () =>
    select(recorded("wit-5642.cesr"), identifiers.controller),
  );
  refused("no-inception", () => select(new Uint8Array(), A));
  // the named identifier appears only in later events
  const mine = log(A, 3);
  refused("no-inception", () =>
    select(stream(mine[1]!.bytes, mine[2]!.bytes), A),
  );
});

test("an answer holding a delegated inception or rotation of the identifier is refused delegated, even with an icp present", () => {
  refused("delegated", () =>
    select(recorded("agent-oobi.cesr"), identifiers.delegatedAgent),
  );
  const mine = log(A, 2);
  const dip = message(
    { t: "dip", i: A, s: "0", d: "Z", di: B },
    group(filler(2)),
  );
  refused("delegated", () => select(stream(dip), A));
  refused("delegated", () => select(stream(mine[0]!.bytes, dip), A));
  const drt = message(
    { t: "drt", i: A, s: "1", d: "Q", p: "Z" },
    group(filler(2)),
  );
  refused("delegated", () =>
    select(stream(mine[0]!.bytes, mine[1]!.bytes, drt), A),
  );
  // a delegation of another identifier is no business of this one
  assert.ok(
    select(
      stream(
        mine[0]!.bytes,
        message({ t: "dip", i: B, s: "0", d: "W" }),
        mine[1]!.bytes,
      ),
      A,
    ).length > 0,
  );
});

test("events that do not run s = 0, 1, 2, … are refused out-of-sequence: a gap, a repeat, a late inception, a first event that is not s 0", () => {
  const mine = log(A, 5);
  const bytes = (...ns: number[]) => stream(...ns.map((n) => mine[n]!.bytes));
  refused("out-of-sequence", () => select(bytes(0, 2), A));
  refused("out-of-sequence", () => select(bytes(0, 1, 1, 2), A));
  refused("out-of-sequence", () => select(bytes(0, 1, 2, 2), A));
  refused("out-of-sequence", () => select(bytes(0, 2, 1), A));
  refused("out-of-sequence", () => select(bytes(1, 0), A));
  refused("out-of-sequence", () => select(bytes(0, 0), A));
  // a second inception whose sequence number and prior digest follow on
  const second = message(
    { ...event("icp", A, 1, "D1", "D0") },
    group(filler(1)),
  );
  refused("out-of-sequence", () => select(stream(mine[0]!.bytes, second), A));
  // a first event that is not an inception, followed by an inception that numbers on from it
  const rotFirst = message(event("rot", A, 0, "D0"), group(filler(1)));
  const icpNext = message(event("icp", A, 1, "D1", "D0"), group(filler(1)));
  refused("out-of-sequence", () => select(stream(rotFirst, icpNext), A));
  // an inception that is not the first event of the identifier
  const another = message(event("icp", A, 0, "Dother"), group(filler(1)));
  refused("out-of-sequence", () =>
    select(stream(mine[0]!.bytes, mine[1]!.bytes, another), A),
  );
  // a sequence number that is not text
  const odd = message({ t: "icp", i: A, s: 0, d: "D0" }, group(filler(1)));
  refused("out-of-sequence", () => select(stream(odd), A));
  const bare = message({ t: "icp", i: A, d: "D0" }, group(filler(1)));
  refused("out-of-sequence", () => select(stream(bare), A));
});

test("an event whose prior digest is not the digest of the event before it is refused out-of-sequence", () => {
  const mine = log(A, 4);
  const wrong = message({ ...mine[2]!.fields, p: "Dwrong" }, group(filler(1)));
  refused("out-of-sequence", () =>
    select(stream(mine[0]!.bytes, mine[1]!.bytes, wrong, mine[3]!.bytes), A),
  );
  const missing = { ...mine[1]!.fields } as Record<string, unknown>;
  delete missing.p;
  refused("out-of-sequence", () =>
    select(stream(mine[0]!.bytes, message(missing)), A),
  );
});

test("a recorded rotation answer with one byte of a prior digest changed is refused out-of-sequence, and with a sequence number changed too", () => {
  const original = recorded("agent-oobi-sn1.cesr");
  const frames = frameStream(original);
  const rot = frames[1]!;
  const bodyText = new TextDecoder().decode(rot.body);
  const priorAt =
    rot.start +
    new TextEncoder().encode(bodyText.slice(0, bodyText.indexOf('"p":"') + 5))
      .length;
  const bad = original.slice();
  bad[priorAt + 3] = bad[priorAt + 3] === 0x41 ? 0x42 : 0x41;
  refused("out-of-sequence", () => select(bad, identifiers.agent));
  const sAt =
    rot.start +
    new TextEncoder().encode(bodyText.slice(0, bodyText.indexOf('"s":"') + 5))
      .length;
  const gap = original.slice();
  gap[sAt] = "2".charCodeAt(0);
  refused("out-of-sequence", () => select(gap, identifiers.agent));
  // the unedited answer is accepted: the edits are what the refusals answer
  assert.equal(
    sha256(select(original, identifiers.agent)),
    sha256(recorded(`${identifiers.agent}-rot1-kel.cesr`)),
  );
});

test("an answer that cannot be framed is refused unframeable-stream by the framing, before any selection", () => {
  refused("unframeable-stream", () =>
    select(concat(recorded("wit-5642.cesr"), text("tail")), identifiers.agent),
  );
});

test("the event's own attachment is whatever follows it: an event with no attachment is kept as it is", () => {
  const first = message(event("icp", A, 0, "D0"));
  const second = message(event("ixn", A, 1, "D1", "D0"), group(filler(2)));
  assert.ok(same(select(stream(first, second), A), concat(first, second)));
});

test("the identifier of an OOBI URL is the segment after /oobi/, from a KERIA agent, a witness or a bare form", () => {
  for (const url of [
    `http://127.0.0.1:3902/oobi/${A}/agent/EHKZ2H8mezWqQY8blGXzVfOTCZk-7HjhbhR89iT-bT21`,
    `http://witnesses:5642/oobi/${A}/witness/BBilc4-L3tFUnfM_wJr4S4OJanAv_VmF_dJNN6vkf2Ha`,
    `https://keria.example/oobi/${A}`,
    `https://keria.example/oobi/${A}/`,
    `https://keria.example/oobi/${A}?name=alice#top`,
    `http://[::1]:5642/oobi/${A}/witness/x`,
  ])
    assert.equal(identifierOfOobi(url), A, url);
  assert.equal(identifierOfOobi(`http://h/prefix/oobi/${B}/agent/x`), B);
});

test("a URL that names no identifier after /oobi/ is refused no-oobi-url", () => {
  for (const url of [
    "http://127.0.0.1:3902/",
    "http://127.0.0.1:3902/oobi",
    "http://127.0.0.1:3902/oobi/",
    "http://127.0.0.1:3902/oobi//agent/x",
    `http://127.0.0.1:3902/other/${A}`,
    "not a url",
    "",
  ])
    refused("no-oobi-url", () => identifierOfOobi(url));
});

test("whatever a refusal quotes from the answer, it stays one line: a sequence number or identifier holding a line break", () => {
  for (const breaker of lineBreakers) {
    const odd = message(
      { t: "icp", i: A, s: `0${breaker}forged: line`, d: "D0" },
      group(filler(1)),
    );
    assert.throws(
      () => select(stream(odd), A),
      (error: unknown) =>
        error instanceof KelRefusal &&
        error.reason === "out-of-sequence" &&
        !breaksALine.test(error.message) &&
        error.message.includes("forged: line"),
      JSON.stringify(breaker),
    );
    const named = `E${breaker}X`;
    assert.throws(
      () => select(stream(message(event("icp", A, 0, "D0"))), named),
      (error: unknown) =>
        error instanceof KelRefusal &&
        error.reason === "no-inception" &&
        !breaksALine.test(error.message),
      JSON.stringify(breaker),
    );
    assert.throws(
      () =>
        select(stream(message({ t: "dip", i: named, s: "0", d: "D" })), named),
      (error: unknown) =>
        error instanceof KelRefusal &&
        error.reason === "delegated" &&
        !breaksALine.test(error.message),
      JSON.stringify(breaker),
    );
  }
});

test("a refusal made of any text is one line, and the text is still there to read", () => {
  for (const breaker of lineBreakers) {
    const error = new KelRefusal("fetch-failed", `before${breaker}after`);
    assert.ok(!breaksALine.test(error.message), JSON.stringify(breaker));
    assert.ok(error.message.startsWith("fetch-failed: before"));
    assert.ok(error.message.endsWith("after"));
  }
  // a plain message is not changed
  assert.equal(
    new KelRefusal("no-inception", "nothing odd").message,
    "no-inception: nothing odd",
  );
});
