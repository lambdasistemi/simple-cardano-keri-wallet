import { concat } from "./bytes.js";

// Just enough of the flat encoding of Untyped Plutus Core to apply one data constant to a program the way
// `aiken blueprint apply` does: the program is read into a term tree and written again under a new
// application node. The bits cannot simply be copied behind a new tag, because byte strings are padded to a
// byte boundary and moving them by one tag moves their padding.

type Type = { tag: number } | { list: Type } | { pair: [Type, Type] };

type Value = bigint | Uint8Array | boolean | null | Value[] | [Value, Value];

type Term =
  | { kind: "var"; index: bigint }
  | { kind: "delay" | "lambda" | "force"; body: Term }
  | { kind: "apply"; function: Term; argument: Term }
  | { kind: "constant"; tags: number[]; value: Value }
  | { kind: "error" }
  | { kind: "builtin"; id: number }
  | { kind: "constr"; index: bigint; fields: Term[] }
  | { kind: "case"; scrutinee: Term; branches: Term[] };

const typeOf = (tags: number[]): Type => {
  const parse = (at: number): [Type, number] => {
    const tag = tags[at];
    if (tag === undefined) throw new Error("flat: truncated type");
    if (tag !== 7) return [{ tag }, at + 1];
    if (tags[at + 1] === 5) {
      const [element, next] = parse(at + 2);
      return [{ list: element }, next];
    }
    if (tags[at + 1] === 7 && tags[at + 2] === 6) {
      const [first, afterFirst] = parse(at + 3);
      const [second, next] = parse(afterFirst);
      return [{ pair: [first, second] }, next];
    }
    throw new Error("flat: unknown type application");
  };
  return parse(0)[0];
};

class Reader {
  pos = 0;
  constructor(readonly bytes: Uint8Array) {}

  bit(): number {
    const byte = this.bytes[this.pos >>> 3];
    if (byte === undefined) throw new Error("flat: past the end");
    return (byte >>> (7 - (this.pos++ & 7))) & 1;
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

  filler(): void {
    while (this.bit() === 0) continue;
    if (this.pos % 8 !== 0) throw new Error("flat: filler does not end a byte");
  }

  byteString(): Uint8Array {
    this.filler();
    const chunks: Uint8Array[] = [];
    for (let size = this.take(8); size > 0; size = this.take(8)) {
      chunks.push(Uint8Array.from({ length: size }, () => this.take(8)));
    }
    return concat(...chunks);
  }

  list<T>(item: () => T): T[] {
    const items: T[] = [];
    while (this.bit() === 1) items.push(item());
    return items;
  }
}

class Writer {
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

  natural(value: bigint): void {
    let rest = value;
    do {
      const group = Number(rest & 0x7fn);
      rest >>= 7n;
      this.bits(rest > 0n ? group | 0x80 : group, 8);
    } while (rest > 0n);
  }

  filler(): void {
    this.bits(1, 8 - (this.used % 8));
  }

  byteString(bytes: Uint8Array): void {
    this.filler();
    for (let at = 0; at < bytes.length; at += 255) {
      const chunk = bytes.subarray(at, at + 255);
      this.bits(chunk.length, 8);
      for (const byte of chunk) this.bits(byte, 8);
    }
    this.bits(0, 8);
  }

  list<T>(items: T[], item: (value: T) => void): void {
    for (const value of items) {
      this.bits(1, 1);
      item(value);
    }
    this.bits(0, 1);
  }

  result(): Uint8Array {
    return Uint8Array.from(this.bytes);
  }
}

const readValue = (r: Reader, type: Type): Value => {
  if ("list" in type) return r.list(() => readValue(r, type.list));
  if ("pair" in type)
    return [readValue(r, type.pair[0]), readValue(r, type.pair[1])];
  switch (type.tag) {
    case 0:
      return r.natural();
    case 1:
    case 2:
    case 8:
    case 9:
    case 10:
      return r.byteString();
    case 3:
      return null;
    case 4:
      return r.bit() === 1;
    default:
      throw new Error(`flat: unknown constant type ${type.tag}`);
  }
};

const writeValue = (w: Writer, type: Type, value: Value): void => {
  if ("list" in type)
    return w.list(value as Value[], (item) => writeValue(w, type.list, item));
  if ("pair" in type) {
    const [first, second] = value as [Value, Value];
    writeValue(w, type.pair[0], first);
    return writeValue(w, type.pair[1], second);
  }
  switch (type.tag) {
    case 0:
      return w.natural(value as bigint);
    case 3:
      return;
    case 4:
      return w.bits(value ? 1 : 0, 1);
    default:
      return w.byteString(value as Uint8Array);
  }
};

const readTerm = (r: Reader): Term => {
  switch (r.take(4)) {
    case 0:
      return { kind: "var", index: r.natural() };
    case 1:
      return { kind: "delay", body: readTerm(r) };
    case 2:
      return { kind: "lambda", body: readTerm(r) };
    case 3: {
      const fn = readTerm(r);
      return { kind: "apply", function: fn, argument: readTerm(r) };
    }
    case 4: {
      const tags = r.list(() => r.take(4));
      return { kind: "constant", tags, value: readValue(r, typeOf(tags)) };
    }
    case 5:
      return { kind: "force", body: readTerm(r) };
    case 6:
      return { kind: "error" };
    case 7:
      return { kind: "builtin", id: r.take(7) };
    case 8: {
      const index = r.natural();
      return { kind: "constr", index, fields: r.list(() => readTerm(r)) };
    }
    case 9: {
      const scrutinee = readTerm(r);
      return { kind: "case", scrutinee, branches: r.list(() => readTerm(r)) };
    }
    default:
      throw new Error("flat: unknown term tag");
  }
};

const writeTerm = (w: Writer, t: Term): void => {
  switch (t.kind) {
    case "var":
      w.bits(0, 4);
      return w.natural(t.index);
    case "delay":
      w.bits(1, 4);
      return writeTerm(w, t.body);
    case "lambda":
      w.bits(2, 4);
      return writeTerm(w, t.body);
    case "apply":
      w.bits(3, 4);
      writeTerm(w, t.function);
      return writeTerm(w, t.argument);
    case "constant":
      w.bits(4, 4);
      w.list(t.tags, (tag) => w.bits(tag, 4));
      return writeValue(w, typeOf(t.tags), t.value);
    case "force":
      w.bits(5, 4);
      return writeTerm(w, t.body);
    case "error":
      return w.bits(6, 4);
    case "builtin":
      w.bits(7, 4);
      return w.bits(t.id, 7);
    case "constr":
      w.bits(8, 4);
      w.natural(t.index);
      return w.list(t.fields, (field) => writeTerm(w, field));
    case "case":
      w.bits(9, 4);
      writeTerm(w, t.scrutinee);
      return w.list(t.branches, (branch) => writeTerm(w, branch));
  }
};

const cborBytes = (payload: Uint8Array): Uint8Array => {
  const n = payload.length;
  const head =
    n < 24
      ? [0x40 | n]
      : n < 256
        ? [0x58, n]
        : n < 65536
          ? [0x59, n >>> 8, n & 255]
          : [0x5a, n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  return concat(Uint8Array.from(head), payload);
};

const unCborBytes = (wrapped: Uint8Array): Uint8Array => {
  const info = (wrapped[0] ?? 0) & 31;
  const size =
    info < 24 ? 0 : info === 24 ? 1 : info === 25 ? 2 : info === 26 ? 4 : -1;
  if ((wrapped[0] ?? 0) >>> 5 !== 2 || size < 0)
    throw new Error("compiled code is not a CBOR byte string");
  let length = size === 0 ? info : 0;
  for (let i = 0; i < size; i++) length = length * 256 + wrapped[1 + i]!;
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
  const r = new Reader(unCborBytes(compiledCode));
  const version = [r.natural(), r.natural(), r.natural()];
  const program = readTerm(r);
  r.filler();
  const w = new Writer();
  for (const part of version) w.natural(part);
  writeTerm(w, {
    kind: "apply",
    function: program,
    argument: { kind: "constant", tags: [8], value: dataCbor },
  });
  w.filler();
  return cborBytes(w.result());
};
