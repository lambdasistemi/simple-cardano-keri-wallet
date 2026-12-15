import { blake3 } from "@noble/hashes/blake3";
import type { Signer } from "../../src/vectors/signer.js";

/**
 * The key events of one witnessed identifier and the key-state replies of its witness, written the way keripy writes them: the
 * journey holds the keys, so it can state any state of the identifier and have the witness's key sign it.
 */

const b64 = (bytes: Uint8Array): string =>
  Buffer.from(bytes).toString("base64url");
const b64chars =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/** CESR text of 32 raw bytes under a one-character code: the code replaces the padding character of the encoded padded bytes. */
const qb64 = (code: string, raw: Uint8Array): string =>
  code + b64(Buffer.concat([Buffer.alloc(1), raw])).slice(1);

export const keyText = (key: Uint8Array): string => qb64("D", key);
export const witnessText = (key: Uint8Array): string => qb64("B", key);
export const digestText = (bytes: Uint8Array): string =>
  qb64("E", blake3(bytes, { dkLen: 32 }));
/** The commitment to a next key: the digest of the key's own text. */
export const nextText = (key: Uint8Array): string =>
  digestText(Buffer.from(keyText(key), "ascii"));

/** An indexed Ed25519 signature: a two-character code that carries the index, then the signature. */
const indexed = (index: number, signature: Uint8Array): string =>
  "A" +
  b64chars[index] +
  b64(Buffer.concat([Buffer.alloc(2), signature])).slice(2);

const counter = (code: string, count: number): string =>
  `${code}${b64chars[count >> 6]}${b64chars[count & 63]}`;

export type Event = {
  said: string;
  ked: Record<string, string | string[]>;
  body: Buffer;
  /** The body followed by the group of attachments: the controller's signatures and the witnesses' receipts. */
  message: Buffer;
};

const serialise = (fields: Record<string, unknown>): string => {
  const ked = { v: "KERI10JSON000000_", ...fields };
  const size = Buffer.byteLength(JSON.stringify(ked));
  return JSON.stringify({
    ...ked,
    v: `KERI10JSON${size.toString(16).padStart(6, "0")}_`,
  });
};

const made = (
  type: "icp" | "rot",
  fields: Record<string, unknown>,
  signers: Signer[],
  witnesses: Signer[],
): Event => {
  const hashes = "#".repeat(44);
  const dressed = (d: string, i: string): string =>
    serialise({ t: type, d, i, ...fields });
  const inception = type === "icp";
  const said = digestText(
    Buffer.from(dressed(hashes, inception ? hashes : String(fields.i))),
  );
  const text = dressed(said, inception ? said : String(fields.i));
  const body = Buffer.from(text);
  const inner =
    counter("-A", signers.length) +
    signers.map((s, i) => indexed(i, s.sign(body))).join("") +
    counter("-B", witnesses.length) +
    witnesses.map((w, i) => indexed(i, w.sign(body))).join("");
  return {
    said,
    ked: JSON.parse(text),
    body,
    message: Buffer.concat([
      body,
      Buffer.from(counter("-V", inner.length / 4) + inner),
    ]),
  };
};

export type Identity = {
  keys: Signer[];
  next: Signer[];
  witnesses: Signer[];
  toad: number;
};

/** The witnessed inception of an identifier with one current key and one next key, signed by the key and receipted by the witnesses. */
export const inception = (who: Identity): Event =>
  made(
    "icp",
    {
      s: "0",
      kt: "1",
      k: who.keys.map((k) => keyText(k.publicKey)),
      nt: "1",
      n: who.next.map((k) => nextText(k.publicKey)),
      bt: String(who.toad),
      b: who.witnesses.map((w) => witnessText(w.publicKey)),
      c: [],
      a: [],
    },
    who.keys,
    who.witnesses,
  );

/** The rotation to the keys of `who`, signed by them and receipted by the witnesses. */
export const rotation = (
  aid: string,
  prior: string,
  s: number,
  who: Identity,
): Event =>
  made(
    "rot",
    {
      i: aid,
      s: String(s),
      p: prior,
      kt: "1",
      k: who.keys.map((k) => keyText(k.publicKey)),
      nt: "1",
      n: who.next.map((k) => nextText(k.publicKey)),
      bt: String(who.toad),
      br: [],
      ba: [],
      a: [],
    },
    who.keys,
    who.witnesses,
  );

const dateText = (ms: number): string =>
  new Date(ms).toISOString().replace("Z", "000+00:00");
const quoted = (xs: string[]): string => xs.map((x) => `"${x}"`).join(",");

/**
 * The witness's signed key-state reply for the state an event leaves, answered at `answeredMs`, as the stream the mint reads: the
 * body, then one receipt couple of the witness's key and its signature over the exact bytes of the body.
 */
export const reply = (r: {
  witness: Signer;
  aid: string;
  event: Event;
  witnesses: Signer[];
  answeredMs: number;
  firstSeenMs: number;
}): Buffer => {
  const k = r.event.ked as Record<string, string | string[]>;
  const rest = [
    '_","t":"rpy","d":"',
    digestText(
      Buffer.from(
        `reply:${witnessText(r.witness.publicKey)}:${r.answeredMs}:${r.event.said}`,
      ),
    ),
    '","dt":"',
    dateText(r.answeredMs),
    '","r":"/ksn/',
    witnessText(r.witness.publicKey),
    '","a":{"vn":[1,0],"i":"',
    r.aid,
    '","s":"',
    k.s,
    '","p":"',
    k.p ?? "",
    '","d":"',
    r.event.said,
    '","f":"0","dt":"',
    dateText(r.firstSeenMs),
    '","et":"',
    k.t,
    '","kt":"',
    k.kt,
    '","k":[',
    quoted(k.k as string[]),
    '],"nt":"',
    k.nt,
    '","n":[',
    quoted(k.n as string[]),
    '],"bt":"',
    k.bt,
    '","b":[',
    quoted(r.witnesses.map((w) => witnessText(w.publicKey))),
    '],"c":[],"ee":{"s":"',
    k.s,
    '","d":"',
    r.event.said,
    '","br":[],"ba":[]},"di":""}}',
  ].join("");
  const body = Buffer.from(
    `{"v":"KERI10JSON${(rest.length + 22).toString(16).padStart(6, "0")}${rest}`,
  );
  const cigar = b64(
    Buffer.concat([Buffer.from([0xd0, 0x10]), r.witness.sign(body)]),
  );
  return Buffer.concat([
    body,
    Buffer.from(`-CAB${witnessText(r.witness.publicKey)}${cigar}`),
  ]);
};
