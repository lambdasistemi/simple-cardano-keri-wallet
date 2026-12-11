import assert from "node:assert/strict";
import { test } from "node:test";
import { frameStream, type FramedMessage } from "../src/layouts/cesr-stream.js";
import { KelRefusal } from "../src/refusal.js";
import {
  body,
  cases,
  concat,
  filler,
  group,
  identifiers,
  message,
  recorded,
  same,
  text,
} from "./support/oobi.js";

/** The messages tile the stream: no gap, no overlap, the first starts at 0 and the last ends at the end. */
const assertTiles = (messages: FramedMessage[], stream: Uint8Array): void => {
  let at = 0;
  for (const m of messages) {
    assert.equal(m.start, at, "a gap or an overlap before the message");
    assert.ok(
      m.start <= m.bodyEnd && m.bodyEnd <= m.end,
      "the ranges are in order",
    );
    assert.ok(same(m.body, stream.slice(m.start, m.bodyEnd)));
    assert.ok(same(m.attachments, stream.slice(m.bodyEnd, m.end)));
    at = m.end;
  }
  assert.equal(at, stream.length, "bytes after the last message");
};

const refusedAt = (stream: Uint8Array, offset: number): void =>
  assert.throws(
    () => frameStream(stream),
    (error: unknown) =>
      error instanceof KelRefusal &&
      error.reason === "unframeable-stream" &&
      error.message.includes(`offset ${offset}`) &&
      !error.message.includes("\n"),
    `offset ${offset}`,
  );

for (const { answer } of cases) {
  test(`${answer}: the framed messages tile the answer, each body a version-sized JSON object`, () => {
    const stream = recorded(answer);
    const messages = frameStream(stream);
    assert.ok(messages.length >= 2, `${messages.length} messages`);
    assertTiles(messages, stream);
    for (const m of messages) {
      assert.match(
        new TextDecoder().decode(m.body),
        /^\{"v":"KERI10JSON[0-9a-f]{6}_"/,
      );
      assert.equal(
        parseInt(new TextDecoder().decode(m.body.slice(16, 22)), 16),
        m.body.length,
      );
    }
  });
}

test("the recorded KERIA answer is framed as its six messages, with the fields the selector reads", () => {
  const messages = frameStream(recorded("agent-oobi.cesr"));
  assert.deepEqual(
    messages.map((m) => [m.t, m.i, m.s]),
    [
      ["icp", identifiers.agent, "0"],
      ["icp", identifiers.controller, "0"],
      ["ixn", identifiers.controller, "1"],
      ["dip", identifiers.delegatedAgent, "0"],
      ["rpy", undefined, undefined],
      ["rpy", undefined, undefined],
    ],
  );
  assert.equal(messages[0]!.body.length, 580);
  assert.equal(messages[0]!.attachments.length, 692);
  assert.equal(messages[0]!.d, identifiers.agent);
});

test("the tiling check can fail: a framing with a message left out does not tile", () => {
  const stream = recorded("agent-oobi.cesr");
  const messages = frameStream(stream);
  assert.throws(() => assertTiles(messages.slice(1), stream));
  assert.throws(() => assertTiles(messages.slice(0, -1), stream));
  assert.throws(() => assertTiles([messages[0]!, messages[2]!], stream));
});

test("an empty answer has no messages", () => {
  assert.deepEqual(frameStream(new Uint8Array()), []);
});

test("a message with no attachments is framed, with empty attachments", () => {
  const stream = concat(
    body({ t: "rpy", r: "/loc/scheme" }),
    body({ t: "rpy" }),
  );
  const messages = frameStream(stream);
  assert.equal(messages.length, 2);
  assert.equal(messages[0]!.attachments.length, 0);
  assertTiles(messages, stream);
});

test("framing follows the sizes: a body that holds text that looks like a message or a counter stays one message", () => {
  const trap = `{"v":"KERI10JSON000012_","t":"icp"}-VAB-AAB{`;
  const stream = concat(
    message({ t: "rpy", a: { note: trap } }, group(filler(5))),
    message({ t: "rpy", a: { note: "second" } }, group(filler(3))),
  );
  const messages = frameStream(stream);
  assert.equal(messages.length, 2);
  assertTiles(messages, stream);
  assert.equal(
    (
      JSON.parse(new TextDecoder().decode(messages[0]!.body)) as {
        a: { note: string };
      }
    ).a.note,
    trap,
  );
});

test("the size is in bytes: a body with multi-byte text is framed whole", () => {
  const stream = concat(
    message({ t: "rpy", a: { note: "caffè → ☕" } }, group(filler(2))),
    message({ t: "rpy" }),
  );
  const messages = frameStream(stream);
  assert.equal(messages.length, 2);
  assertTiles(messages, stream);
});

test("a group is as long as its counter says: several groups follow one body, in both counter sizes", () => {
  const stream = concat(
    message(
      { t: "icp", i: "E1", s: "0", d: "E1" },
      group(filler(7)),
      group(filler(1), true),
      group(filler(0)),
    ),
    message(
      { t: "rot", i: "E1", s: "1", d: "E2", p: "E1" },
      group(filler(4), true),
    ),
  );
  const messages = frameStream(stream);
  assert.equal(messages.length, 2);
  assert.equal(messages[0]!.attachments.length, 4 + 28 + 8 + 4 + 4);
  assert.equal(messages[1]!.attachments.length, 8 + 16);
  assertTiles(messages, stream);
});

test("a stream truncated inside a message body is refused at the start of that body", () => {
  const stream = recorded("agent-oobi.cesr");
  const first = frameStream(stream)[0]!;
  refusedAt(stream.slice(0, 1), 0);
  refusedAt(stream.slice(0, first.bodyEnd - 1), 0);
  const second = frameStream(stream)[1]!;
  refusedAt(stream.slice(0, second.start + 10), second.start);
});

test("a stream truncated inside an attachment group is refused at the start of that group", () => {
  const stream = recorded("agent-oobi.cesr");
  const first = frameStream(stream)[0]!;
  refusedAt(stream.slice(0, first.bodyEnd + 2), first.bodyEnd);
  refusedAt(stream.slice(0, first.end - 1), first.bodyEnd);
});

test("every cut of a recorded answer is refused except at a place a message or its group ends", () => {
  for (const { answer } of cases) {
    const stream = recorded(answer);
    const whole = frameStream(stream);
    const allowed = new Set<number>([0]);
    for (const m of whole) {
      allowed.add(m.start);
      allowed.add(m.bodyEnd);
      allowed.add(m.end);
    }
    let refused = 0;
    let framed = 0;
    for (let cut = 0; cut <= stream.length; cut++) {
      const part = stream.slice(0, cut);
      if (allowed.has(cut)) {
        assertTiles(frameStream(part), part);
        framed++;
      } else {
        assert.throws(
          () => frameStream(part),
          (e: unknown) =>
            e instanceof KelRefusal && e.reason === "unframeable-stream",
          `${answer} cut at ${cut}`,
        );
        refused++;
      }
    }
    assert.ok(refused > stream.length / 2, `${answer}: ${refused} refused`);
    assert.ok(framed >= 3, `${answer}: ${framed} framed`);
  }
});

test("bytes after the last message are refused at their start", () => {
  const stream = recorded("wit-5642.cesr");
  refusedAt(concat(stream, text("\n")), stream.length);
  refusedAt(concat(stream, text("trailing")), stream.length);
  refusedAt(concat(stream, new Uint8Array([0])), stream.length);
});

test("a counter that is not a known group is refused at the counter, not skipped", () => {
  const first = message({ t: "icp", i: "E1", s: "0", d: "E1" });
  for (const counter of ["-AAB", "-GAB", "-ZCs", "-0ZAAAAA", "-"]) {
    const stream = concat(first, text(counter + "AAAA".repeat(10)));
    refusedAt(stream, first.length);
  }
});

test("a body whose version string gives the wrong size is refused at the body", () => {
  const first = message({ t: "rpy" }, group(filler(2)));
  const next = message({ t: "rpy" });
  const stream = concat(first, next);
  for (const delta of [-5, -1, 1, 7, 40]) {
    const edited = stream.slice();
    const size = first.length - 4 - 8 + delta;
    edited.set(text(size.toString(16).padStart(6, "0")), 16);
    assert.throws(
      () => frameStream(edited),
      (e: unknown) =>
        e instanceof KelRefusal && e.reason === "unframeable-stream",
      `delta ${delta}`,
    );
  }
});

test("bytes that are not a message where a message must start are refused there", () => {
  const first = message({ t: "rpy" }, group(filler(1)));
  for (const junk of [
    "garbage here",
    '{"v":"KERI10CBOR000020_"}',
    '{"t":"icp"}',
  ]) {
    refusedAt(concat(first, text(junk)), first.length);
  }
  refusedAt(text("plain text answer"), 0);
});

test("a body that is not a JSON object is refused at the body", () => {
  const bad = text('{"v":"KERI10JSON000012_"}'); // 25 bytes long, size says 0x12 = 18
  refusedAt(bad, 0);
  const notJson = text('{"v":"KERI10JSON000019_" xx }');
  refusedAt(notJson, 0);
});
