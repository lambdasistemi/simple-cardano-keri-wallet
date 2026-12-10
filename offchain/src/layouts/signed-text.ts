export const domain = "simple-cardano-keri-wallet/unlock/1";

export type SignedTextInput = {
  spent: { transactionId: string; index: number };
  paymentAddress: string;
  paymentLovelace: bigint;
  changeLovelace?: bigint;
};

export const signedText = (_input: SignedTextInput): Uint8Array => {
  throw new Error("not built yet");
};
