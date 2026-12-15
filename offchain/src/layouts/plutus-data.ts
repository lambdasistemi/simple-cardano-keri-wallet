import * as C from "@emurgo/cardano-serialization-lib-nodejs";
import { concat } from "./bytes.js";

export type PlutusData =
  | bigint
  | Uint8Array
  | PlutusData[]
  | { readonly constr: number; readonly fields: PlutusData[] };

export const constr = (index: number, ...fields: PlutusData[]): PlutusData => ({
  constr: index,
  fields,
});

const head = (major: number, value: bigint): Uint8Array => {
  const m = major << 5;
  if (value < 24n) return Uint8Array.of(m | Number(value));
  if (value < 0x100n) return Uint8Array.of(m | 24, Number(value));
  if (value < 0x10000n)
    return Uint8Array.of(m | 25, Number(value >> 8n), Number(value & 0xffn));
  const wide = value < 0x100000000n;
  const out = new Uint8Array(wide ? 5 : 9);
  out[0] = m | (wide ? 26 : 27);
  let rest = value;
  for (let at = out.length - 1; at > 0; at--) {
    out[at] = Number(rest & 0xffn);
    rest >>= 8n;
  }
  return out;
};

const byteString = (bytes: Uint8Array): Uint8Array => {
  if (bytes.length <= 64) return concat(head(2, BigInt(bytes.length)), bytes);
  const chunks: Uint8Array[] = [Uint8Array.of(0x5f)];
  for (let at = 0; at < bytes.length; at += 64) {
    const chunk = bytes.slice(at, at + 64);
    chunks.push(head(2, BigInt(chunk.length)), chunk);
  }
  chunks.push(Uint8Array.of(0xff));
  return concat(...chunks);
};

const bigNumber = (tag: number, magnitude: bigint): Uint8Array => {
  const digits = magnitude.toString(16);
  const padded = digits.length % 2 === 0 ? digits : `0${digits}`;
  return concat(
    Uint8Array.of(0xc0 | tag),
    byteString(new Uint8Array(Buffer.from(padded, "hex"))),
  );
};

const integer = (n: bigint): Uint8Array => {
  const limit = 1n << 64n;
  if (n >= 0n) return n < limit ? head(0, n) : bigNumber(2, n);
  const magnitude = -1n - n;
  return magnitude < limit ? head(1, magnitude) : bigNumber(3, magnitude);
};

const list = (items: PlutusData[]): Uint8Array =>
  items.length === 0
    ? Uint8Array.of(0x80)
    : concat(
        Uint8Array.of(0x9f),
        ...items.map(encodePlutusData),
        Uint8Array.of(0xff),
      );

const constructor = (index: number, fields: PlutusData[]): Uint8Array => {
  if (!Number.isInteger(index) || index < 0)
    throw new Error(`constructor index ${index}`);
  if (index < 7) return concat(head(6, BigInt(121 + index)), list(fields));
  if (index < 128)
    return concat(head(6, BigInt(1280 + index - 7)), list(fields));
  return concat(
    head(6, 102n),
    Uint8Array.of(0x82),
    integer(BigInt(index)),
    list(fields),
  );
};

/** The CBOR of Plutus data exactly as the ledger and the Aiken `serialise_data` write it. */
export const encodePlutusData = (data: PlutusData): Uint8Array => {
  if (typeof data === "bigint") return integer(data);
  if (data instanceof Uint8Array) return byteString(data);
  if (Array.isArray(data)) return list(data);
  return constructor(data.constr, data.fields);
};

export type Detailed = {
  int?: string | number;
  bytes?: string;
  list?: Detailed[];
  constructor?: string | number;
  fields?: Detailed[];
};

export const plutusDataFromDetailed = (n: Detailed): PlutusData => {
  if (n.int !== undefined) return BigInt(n.int);
  if (n.bytes !== undefined) return new Uint8Array(Buffer.from(n.bytes, "hex"));
  if (n.list !== undefined) return n.list.map(plutusDataFromDetailed);
  if (n.fields !== undefined)
    return {
      constr: Number(n.constructor),
      fields: n.fields.map(plutusDataFromDetailed),
    };
  throw new Error("a datum node of a kind Plutus data does not have");
};

/** The Plutus data that CBOR in hexadecimal writes. */
export const plutusDataFromHex = (cbor: string): PlutusData =>
  plutusDataFromDetailed(
    JSON.parse(
      C.PlutusData.from_hex(cbor).to_json(C.PlutusDatumSchema.DetailedSchema),
    ),
  );
