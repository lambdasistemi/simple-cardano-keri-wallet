import type { OpenLink } from "./approval.js";

export type KelCommand = {
  fetch: (url: string) => Promise<Uint8Array>;
  openLink?: OpenLink;
  oobi?: string;
  out: string;
  timeoutSeconds: number;
  report?: (line: string) => void;
  showQr?: (text: string) => Promise<string>;
  /** Writes a file, whole or not; the default is the file system's. */
  writeFile?: (file: string, bytes: Uint8Array) => void;
};

export const runKel = async (_command: KelCommand): Promise<void> => {
  throw new Error("not implemented");
};
