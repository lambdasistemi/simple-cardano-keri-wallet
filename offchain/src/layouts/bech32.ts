export type Words = { hrp: string; words: number[] };

export const bech32DecodeWords = (_text: string): Words => {
  throw new Error("not built yet");
};

export const bech32EncodeWords = (_value: Words): string => {
  throw new Error("not built yet");
};

/** A Cardano address text: the bytes behind the five-bit words. */
export const bech32Decode = (
  _text: string,
): { hrp: string; bytes: Uint8Array } => {
  throw new Error("not built yet");
};

export const bech32Encode = (_hrp: string, _bytes: Uint8Array): string => {
  throw new Error("not built yet");
};
