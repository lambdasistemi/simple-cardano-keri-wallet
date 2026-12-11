import type { FramedMessage } from "./cesr-stream.js";

export const selectKel = (
  _messages: FramedMessage[],
  _identifier: string,
): Uint8Array => {
  throw new Error("not implemented");
};

export const identifierOfOobi = (_url: string): string => {
  throw new Error("not implemented");
};
