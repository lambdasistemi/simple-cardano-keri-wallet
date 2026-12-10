import { concat } from "./bytes.js";

// Just enough of the flat encoding of Untyped Plutus Core to apply one data constant to a program
// the way `aiken blueprint apply` does: the program's own bits are copied unchanged between a new
// application tag and the constant, so the result is the program Aiken would write.

class Bits {
  pos = 0;
  constructor(readonly bytes: Uint8Array) {}

  at(position: number): number {
    const byte = this.bytes[position >>> 3];
    if (byte === undefined) throw new Error("flat: past the end");
    return (byte >>> (7 - (position & 7))) & 1;
  }

  bit(): number {
    return this.at(this.pos++);
  }

  take(count: number): number {
    let value = 0;
    for (let i = 0; i < count; i++) value = (value << 1) | this.bit();
    return value;
  }

  natural(): bigint {
    let value = 0n;
    let shift = 0n;
    for (;;) {
      const group = BigInt(this.take(8));
      value |= (group & 0x7fn) << shift;
      if ((group & 0x80n) === 0n) return value;
      shift += 7n;
    }
  }

  /** The filler `0*1` up to the next byte boundary. */
  filler(): void {
    while (this.bit() === 0) continue;
    if (this.pos % 8 !== 0) throw new Error("flat: filler does not end a byte");
  }

  blocks(): void {
    for (let size = this.take(8); size > 0; size = this.take(8))
      this.pos += size * 8;
  }
}

type Type =
  | "integer"
  | "bytes"
  | "unit"
  | "bool"
  | "data"
  | { list: Type }
  | { pair: [Type, Type] };

const parseType = (tags: number[], at: number): [Type, number] => {
  switch (tags[at]) {
    case 0:
      return ["integer", at + 1];
    case 1:
    case 2:
    case 9:
    case 10:
    case 11:
      return ["bytes", at + 1];
    case 3:
      return ["unit", at + 1];
    case 4:
      return ["bool", at + 1];
    case 8:
      return ["data", at + 1];
    case 7:
      if (tags[at + 1] === 5) {
        const [element, next] = parseType(tags, at + 2);
        return [{ list: element }, next];
      }
      if (tags[at + 1] === 7 && tags[at + 2] === 6) {
        const [first, afterFirst] = parseType(tags, at + 3);
        const [second, next] = parseType(tags, afterFirst);
        return [{ pair: [first, second] }, next];
      }
      throw new Error("flat: unknown type application");
    default:
      throw new Error(`flat: unknown type tag ${tags[at]}`);
  }
};

const skipValue = (r: Bits, type: Type): void => {
  if (type === "integer") r.natural();
  else if (type === "bytes" || type === "data") {
    r.filler();
    r.blocks();
  } else if (type === "bool") r.bit();
  else if (type === "unit") return;
  else if ("list" in type) while (r.bit() === 1) skipValue(r, type.list);
  else {
    skipValue(r, type.pair[0]);
    skipValue(r, type.pair[1]);
  }
};

const skipList = (r: Bits): void => {
  while (r.bit() === 1) skipTerm(r);
};

const skipTerm = (r: Bits): void => {
  switch (r.take(4)) {
    case 0:
      r.natural();
      return;
    case 1:
    case 2:
    case 5:
      skipTerm(r);
      return;
    case 3:
      skipTerm(r);
      skipTerm(r);
      return;
    case 4: {
      const tags: number[] = [];
      while (r.bit() === 1) tags.push(r.take(4));
      skipValue(r, parseType(tags, 0)[0]);
      return;
    }
    case 6:
      return;
    case 7:
      r.take(7);
      return;
    case 8:
      r.natural();
      skipList(r);
      return;
    case 9:
      skipTerm(r);
      skipList(r);
      return;
    default:
      throw new Error("flat: unknown term tag");
  }
};

class BitWriter {
  private bytes: number[] = [];
  private used = 0;

  bits(value: number, count: number): void {
    for (let i = count - 1; i >= 0; i--) {
      if (this.used % 8 === 0) this.bytes.push(0);
      if ((value >>> i) & 1)
        this.bytes[this.bytes.length - 1]! |= 0x80 >>> (this.used % 8);
      this.used++;
    }
  }

  filler(): void {
    this.bits(1, 8 - (this.used % 8));
  }

  result(): Uint8Array {
    return Uint8Array.from(this.bytes);
  }
}

const cborBytes = (payload: Uint8Array): Uint8Array => {
  const n = payload.length;
  const head =
    n < 24 ? [0x40 | n] : n < 256 ? [0x58, n] : [0x59, n >>> 8, n & 255];
  return concat(Uint8Array.from(head), payload);
};

const unCborBytes = (wrapped: Uint8Array): Uint8Array => {
  const info = (wrapped[0] ?? 0) & 31;
  const size = info < 24 ? 0 : info === 24 ? 1 : info === 25 ? 2 : -1;
  if ((wrapped[0] ?? 0) >>> 5 !== 2 || size < 0)
    throw new Error("compiled code is not a CBOR byte string");
  const length =
    size === 0
      ? info
      : size === 1
        ? wrapped[1]!
        : wrapped[1]! * 256 + wrapped[2]!;
  const payload = wrapped.subarray(1 + size, 1 + size + length);
  if (payload.length !== length || 1 + size + length !== wrapped.length)
    throw new Error("compiled code length");
  return payload;
};

/**
 * The compiled code of a blueprint (a CBOR byte string around the flat program) with one Plutus data
 * constant applied to its program; the same shape back.
 */
export const applyData = (
  compiledCode: Uint8Array,
  dataCbor: Uint8Array,
): Uint8Array => {
  const flat = unCborBytes(compiledCode);
  const r = new Bits(flat);
  for (let i = 0; i < 3; i++) r.natural();
  const start = r.pos;
  skipTerm(r);
  const end = r.pos;
  const w = new BitWriter();
  for (let i = 0; i < start; i++) w.bits(r.at(i), 1);
  w.bits(0b0011, 4);
  for (let i = start; i < end; i++) w.bits(r.at(i), 1);
  w.bits(0b0100, 4);
  w.bits(0b1_1000_0, 6);
  w.filler();
  for (let at = 0; at < dataCbor.length; at += 255) {
    const chunk = dataCbor.subarray(at, at + 255);
    w.bits(chunk.length, 8);
    for (const byte of chunk) w.bits(byte, 8);
  }
  w.bits(0, 8);
  w.filler();
  return cborBytes(w.result());
};
