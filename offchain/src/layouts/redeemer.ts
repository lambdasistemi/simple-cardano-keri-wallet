import { constr, type PlutusData } from "./plutus-data.js";

export type RedeemerForm =
  | {
      kind: "signed";
      signature: Uint8Array;
      paymentIndex: number;
      changeIndex?: number;
    }
  | { kind: "merge" };

const position = (n: number): bigint => {
  if (!Number.isSafeInteger(n) || n < 0)
    throw new Error(`output position ${n}`);
  return BigInt(n);
};

/** The Plutus data of the two redeemer forms: a signed spend (constructor 0) and a merge (constructor 1). */
export const redeemer = (form: RedeemerForm): PlutusData => {
  if (form.kind === "merge") return constr(1);
  if (form.signature.length !== 64)
    throw new Error("an Ed25519 signature has 64 bytes");
  const change =
    form.changeIndex === undefined
      ? constr(1)
      : constr(0, position(form.changeIndex));
  return constr(0, form.signature, position(form.paymentIndex), change);
};
