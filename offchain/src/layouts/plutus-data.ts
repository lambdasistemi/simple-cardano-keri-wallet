export type PlutusData =
  | bigint
  | Uint8Array
  | PlutusData[]
  | { readonly constr: number; readonly fields: PlutusData[] };

export const constr = (index: number, ...fields: PlutusData[]): PlutusData => ({
  constr: index,
  fields,
});

/** The CBOR of Plutus data exactly as the ledger and the Aiken `serialise_data` write it. */
export const encodePlutusData = (_data: PlutusData): Uint8Array => {
  throw new Error("not built yet");
};
