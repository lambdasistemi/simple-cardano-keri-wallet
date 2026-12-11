import { alphabet } from "./cesr.js";
import { KelRefusal } from "../refusal.js";

/** One message of a CESR stream: its body, the attachment groups that follow it, and where both lie in the stream. */
export type FramedMessage = {
  /** Where the body starts, and where it ends (the attachments start there). */
  start: number;
  bodyEnd: number;
  /** Where the attachments end: the start of the next message, or the end of the stream. */
  end: number;
  body: Uint8Array;
  attachments: Uint8Array;
  /** The fields of the body that the selector reads, when the body gives them as text. */
  t?: string;
  i?: string;
  s?: string;
  d?: string;
  p?: string;
};

const ascii = (text: string): number[] => [...text].map((c) => c.charCodeAt(0));

/** The start of every body: the field `v`, whose value is the version string of a JSON message of protocol KERI, version 1.x. */
const versionStart = ascii('{"v":"KERI10JSON');
const hexWidth = 6;
/** The version string ends here: the size digits, an underscore, the closing quote of the value. */
const versionEnd = versionStart.length + hexWidth + 2;
const leastBody = versionEnd + 1;

const unframeable = (offset: number, why: string): KelRefusal =>
  new KelRefusal("unframeable-stream", `${why} at offset ${offset}`);

const hexValue = (byte: number): number =>
  byte >= 0x30 && byte <= 0x39
    ? byte - 0x30
    : byte >= 0x61 && byte <= 0x66
      ? byte - 0x61 + 10
      : byte >= 0x41 && byte <= 0x46
        ? byte - 0x41 + 10
        : -1;

/** The number a counter gives in `width` characters of the base64url alphabet, or undefined if one is not of it. */
const countAt = (
  stream: Uint8Array,
  at: number,
  width: number,
): number | undefined => {
  let count = 0;
  for (let k = 0; k < width; k++) {
    const sextet = alphabet.indexOf(String.fromCharCode(stream[at + k]!));
    if (sextet < 0) return undefined;
    count = count * 64 + sextet;
  }
  return count;
};

const frameBody = (stream: Uint8Array, start: number): number => {
  for (let k = 0; k < versionStart.length; k++)
    if (stream[start + k] !== versionStart[k])
      throw unframeable(start, "no version string of a JSON message");
  let size = 0;
  for (let k = 0; k < hexWidth; k++) {
    const digit = hexValue(stream[start + versionStart.length + k] ?? -1);
    if (digit < 0) throw unframeable(start, "the version string has no size");
    size = size * 16 + digit;
  }
  if (
    stream[start + versionStart.length + hexWidth] !== 0x5f ||
    stream[start + versionEnd - 1] !== 0x22
  )
    throw unframeable(start, "the version string is not closed");
  if (size < leastBody) throw unframeable(start, "the size is too small");
  if (start + size > stream.length)
    throw unframeable(start, "the body is cut short");
  return start + size;
};

const fieldsOf = (
  body: Uint8Array,
  start: number,
): Pick<FramedMessage, "t" | "i" | "s" | "d" | "p"> => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
  } catch {
    throw unframeable(start, "the body is not JSON");
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed))
    throw unframeable(start, "the body is not a JSON object");
  const fields: Pick<FramedMessage, "t" | "i" | "s" | "d" | "p"> = {};
  for (const key of ["t", "i", "s", "d", "p"] as const) {
    const value = (parsed as Record<string, unknown>)[key];
    if (typeof value === "string") fields[key] = value;
  }
  return fields;
};

/** The end of the attachment group that starts at `at`: its counter gives the count of quadlets (four characters each) after it. */
const groupEnd = (stream: Uint8Array, at: number): number => {
  const [code, header, width] =
    stream[at + 1] === 0x56
      ? ["-V", 4, 2]
      : stream[at + 1] === 0x30 && stream[at + 2] === 0x56
        ? ["-0V", 8, 5]
        : ["", 0, 0];
  if (code === "") throw unframeable(at, "a counter that is not a known group");
  if (at + header > stream.length)
    throw unframeable(at, "the group is cut short");
  const count = countAt(stream, at + code.length, width! as number);
  if (count === undefined) throw unframeable(at, "the counter is not text");
  const end = at + (header as number) + 4 * count;
  if (end > stream.length) throw unframeable(at, "the group is cut short");
  return end;
};

/**
 * Frame a CESR stream of JSON messages: each body is as long as its version string says, each attachment group as long as its
 * counter says. The messages tile the stream; whatever cannot be framed is refused with the offset where it starts.
 */
export const frameStream = (stream: Uint8Array): FramedMessage[] => {
  const messages: FramedMessage[] = [];
  let at = 0;
  while (at < stream.length) {
    const bodyEnd = frameBody(stream, at);
    const body = stream.subarray(at, bodyEnd);
    const fields = fieldsOf(body, at);
    let end = bodyEnd;
    while (end < stream.length && stream[end] === 0x2d)
      end = groupEnd(stream, end);
    messages.push({
      start: at,
      bodyEnd,
      end,
      body,
      attachments: stream.subarray(bodyEnd, end),
      ...fields,
    });
    at = end;
  }
  return messages;
};
