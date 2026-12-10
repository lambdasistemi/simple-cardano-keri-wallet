import * as C from "@emurgo/cardano-serialization-lib-nodejs";
import type { ChainOutput } from "../../src/chain/chain.js";
import { encodeKey } from "../../src/layouts/cesr.js";
import { hex } from "../../src/layouts/bytes.js";

type Json = any;

const parse = (datum: string): Json =>
  JSON.parse(
    C.PlutusData.from_hex(datum).to_json(C.PlutusDatumSchema.DetailedSchema),
  );

const write = (json: Json): string =>
  C.PlutusData.from_json(
    JSON.stringify(json),
    C.PlutusDatumSchema.DetailedSchema,
  ).to_hex();

/** The nine fields of the live checkpoint form: identifier, serial, epoch, poisoned, frozen, born at, refund, topped up, keys. */
const live = (json: Json): Json[] => json.fields[0].fields;

export const flag = (on: boolean): Json => ({
  constructor: on ? 1 : 0,
  fields: [],
});

/** The checkpoint output with its datum changed by `edit`, which sees the datum as detailed-schema JSON. */
export const withDatum = (
  output: ChainOutput,
  edit: (datum: Json) => Json | void,
): ChainOutput => {
  const json = parse(output.datum!);
  const edited = edit(json) ?? json;
  return { ...output, datum: write(edited) };
};

export const frozen = (o: ChainOutput): ChainOutput =>
  withDatum(o, (d) => void (live(d)[4] = flag(true)));
export const poisoned = (o: ChainOutput): ChainOutput =>
  withDatum(o, (d) => void (live(d)[3] = flag(true)));
export const bornAt = (o: ChainOutput, milliseconds: number): ChainOutput =>
  withDatum(o, (d) => void (live(d)[5] = { int: milliseconds }));

/** The termination-pending form: constructor 1 holding identifier, serial and epoch. */
export const awaitingTermination = (o: ChainOutput): ChainOutput =>
  withDatum(o, (d) => {
    const [identifier, serial, epoch] = live(d);
    return {
      constructor: 1,
      fields: [{ constructor: 1, fields: [identifier, serial, epoch] }],
    };
  });

/** Not a checkpoint datum of the layout this release reads. */
export const unreadable = (o: ChainOutput): ChainOutput =>
  withDatum(o, (d) => ({ constructor: 0, fields: d.fields }));

/** The checkpoint output with its current key replaced by the given raw key, so that a test can sign for it. */
export const keyedBy = (o: ChainOutput, publicKey: Uint8Array): ChainOutput =>
  withDatum(o, (d) => {
    const material = live(d)[8];
    material.fields[0].list = [
      { bytes: hex(new TextEncoder().encode(encodeKey(publicKey))) },
    ];
  });

export const bornAtOf = (o: ChainOutput): number =>
  Number(live(parse(o.datum!))[5].int);

/** The CESR text of the current key in the datum. */
export const keyOf = (o: ChainOutput): string =>
  Buffer.from(live(parse(o.datum!))[8].fields[0].list[0].bytes, "hex").toString(
    "utf8",
  );
