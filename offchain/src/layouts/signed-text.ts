import { bech32Decode, bech32Encode } from "./bech32.js";
import { utf8 } from "./bytes.js";

export const domain = "simple-cardano-keri-wallet/unlock/1";

export type SignedTextInput = {
  spent: { transactionId: string; index: number };
  paymentAddress: string;
  paymentLovelace: bigint;
  changeLovelace?: bigint;
};

const addressText = (text: string): string => {
  const { hrp, bytes } = bech32Decode(text);
  if (hrp !== "addr" && hrp !== "addr_test")
    throw new Error(`not a Cardano address prefix: ${hrp}`);
  if (bech32Encode(hrp, bytes) !== text)
    throw new Error("address text is not canonical");
  return text;
};

/** The one text the owner signs: JSON, no spaces, keys in this order, integers in decimal. */
export const signedText = ({
  spent,
  paymentAddress,
  paymentLovelace,
  changeLovelace,
}: SignedTextInput): Uint8Array => {
  if (!/^[0-9a-f]{64}$/.test(spent.transactionId))
    throw new Error("transaction id");
  if (!Number.isSafeInteger(spent.index) || spent.index < 0)
    throw new Error("output index");
  if (paymentLovelace <= 0n) throw new Error("payment must be positive");
  if (changeLovelace !== undefined && changeLovelace <= 0n)
    throw new Error("change must be positive when named");
  const change =
    changeLovelace === undefined ? "" : `,"change":${changeLovelace}`;
  return utf8(
    `{"domain":"${domain}","spend":"${spent.transactionId}#${spent.index}","payment":${paymentLovelace},"to":"${addressText(paymentAddress)}"${change}}`,
  );
};
