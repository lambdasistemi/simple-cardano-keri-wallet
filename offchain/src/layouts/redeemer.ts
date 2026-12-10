import type { PlutusData } from "./plutus-data.js";

export type RedeemerForm =
  | {
      kind: "signed";
      signature: Uint8Array;
      paymentIndex: number;
      changeIndex?: number;
    }
  | { kind: "merge" };

export const redeemer = (_form: RedeemerForm): PlutusData => {
  throw new Error("not built yet");
};
