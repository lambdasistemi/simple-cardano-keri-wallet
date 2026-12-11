import type { FramedMessage } from "./cesr-stream.js";
import { KelRefusal } from "../refusal.js";

const own = new Set(["icp", "rot", "ixn"]);
const delegated = new Set(["dip", "drt"]);

const outOfSequence = (detail: string): KelRefusal =>
  new KelRefusal("out-of-sequence", detail);

/**
 * The key event log of one identifier from the messages of an answer: its `icp`, `rot` and `ixn`, each with its attachments,
 * byte for byte, in the order of the answer. Everything else is dropped. Signatures and digests are not checked here.
 */
export const selectKel = (
  messages: FramedMessage[],
  identifier: string,
): Uint8Array => {
  const named = messages.filter((m) => m.i === identifier);
  if (named.some((m) => m.t !== undefined && delegated.has(m.t)))
    throw new KelRefusal(
      "delegated",
      `${identifier} is a delegated identifier, which sckw kel does not read`,
    );
  const kept = named.filter((m) => m.t !== undefined && own.has(m.t));
  if (!kept.some((m) => m.t === "icp"))
    throw new KelRefusal(
      "no-inception",
      `the answer holds no inception of ${identifier}`,
    );
  kept.forEach((m, n) => {
    if ((n === 0) !== (m.t === "icp") || m.s !== n.toString(16))
      throw outOfSequence(
        `event ${n} of ${identifier} is ${m.t} with s ${m.s ?? "missing"}, not ${n === 0 ? "icp" : "an event"} with s ${n.toString(16)}`,
      );
    if (n > 0 && (m.p === undefined || m.p !== kept[n - 1]!.d))
      throw outOfSequence(
        `event ${n} of ${identifier} does not name the digest of the event before it`,
      );
  });
  const out = new Uint8Array(
    kept.reduce((n, m) => n + m.body.length + m.attachments.length, 0),
  );
  let at = 0;
  for (const m of kept) {
    out.set(m.body, at);
    out.set(m.attachments, at + m.body.length);
    at += m.body.length + m.attachments.length;
  }
  return out;
};

/** The identifier an OOBI URL names: the path segment after `/oobi/`. */
export const identifierOfOobi = (url: string): string => {
  let path: string;
  try {
    path = new URL(url).pathname;
  } catch {
    throw new KelRefusal("no-oobi-url", `${url} is not a URL`);
  }
  const segments = path.split("/");
  const identifier = segments[segments.indexOf("oobi") + 1];
  if (segments.indexOf("oobi") < 0 || !identifier)
    throw new KelRefusal(
      "no-oobi-url",
      `${url} names no identifier after /oobi/`,
    );
  return identifier;
};
