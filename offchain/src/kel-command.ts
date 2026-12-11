import { lstatSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import {
  announceLink,
  openCip45Link,
  within,
  type OpenLink,
} from "./approval.js";
import { frameStream } from "./layouts/cesr-stream.js";
import { identifierOfOobi, selectKel } from "./layouts/key-event-log.js";
import { KelRefusal, oneLine, Refusal } from "./refusal.js";

export type KelCommand = {
  /** One GET of the URL: its body, or a failure; any status but 200 is a failure. */
  fetch: (url: string) => Promise<Uint8Array>;
  /** The CIP-45 link to the wallet app, opened when there is no `oobi`. */
  openLink?: OpenLink;
  oobi?: string;
  out: string;
  timeoutSeconds: number;
  report?: (line: string) => void;
  showQr?: (text: string) => Promise<string>;
  /** Writes a file, whole or not; the default is the file system's. */
  writeFile?: (file: string, bytes: Uint8Array) => void;
};

/** The OOBI URL the wallet app gives over CIP-45, with the identifier it names, which must be the one the app reports. */
const askWalletApp = async (
  command: KelCommand,
  report: (line: string) => void,
): Promise<string> => {
  const link = await (command.openLink ?? openCip45Link)();
  try {
    await announceLink(link, {
      waiting: "connect and give its OOBI",
      timeoutSeconds: command.timeoutSeconds,
      report,
      showQr: command.showQr,
    });
    return await within(
      command.timeoutSeconds,
      (async () => {
        const wallet = await link.wallet;
        const { id, oobi } = await wallet.experimental.getKeriIdentifier();
        if (oobi === undefined || oobi === "")
          throw new KelRefusal(
            "no-oobi-url",
            "the wallet app gave no OOBI URL for its identifier",
          );
        const named = identifierOfOobi(oobi);
        if (named !== id)
          throw new KelRefusal(
            "identifier-mismatch",
            `the wallet app is the identity ${id.slice(0, 8)}…, its OOBI URL names ${named.slice(0, 8)}…`,
          );
        return oobi;
      })(),
      `the wallet app did not answer within ${command.timeoutSeconds} seconds`,
    );
  } finally {
    link.close();
  }
};

const fetchAnswer = async (
  command: KelCommand,
  url: string,
): Promise<Uint8Array> => {
  try {
    return await command.fetch(url);
  } catch (error) {
    const cause =
      typeof error === "object" && error !== null
        ? (error as { cause?: unknown }).cause
        : undefined;
    const why = [error, cause]
      .filter((e) => e !== undefined && e !== null)
      .map((e) => (e instanceof Error ? e.message : String(e)))
      .join(": ");
    throw new KelRefusal("fetch-failed", `${url}: ${why}`);
  }
};

/** Write the file whole or not at all: to a name beside it, then renamed over it. */
const writeWhole = (
  write: (file: string, bytes: Uint8Array) => void,
  file: string,
  bytes: Uint8Array,
): void => {
  const staging = `${file}.${process.pid}.partial`;
  // a name that is taken is somebody's file: this run did not make it, so it does not write there and does not remove it
  if (lstatSync(staging, { throwIfNoEntry: false }) !== undefined)
    throw new Refusal(
      oneLine(`cannot write ${file}: ${staging} is already there`),
    );
  try {
    write(staging, bytes);
    renameSync(staging, file);
  } catch (error) {
    // the file at `staging` was not there before this run wrote it
    try {
      unlinkSync(staging);
    } catch {
      /* nothing was staged */
    }
    throw new Refusal(
      oneLine(
        `cannot write ${file}: ${error instanceof Error ? error.message : String(error)}`,
      ),
    );
  }
};

/**
 * The key event log of an identifier, from its OOBI address: given by `--oobi`, or by the wallet app over CIP-45. One request, the
 * identifier's own events cut out of the answer, and the file written only when all of that worked.
 */
export const runKel = async (command: KelCommand): Promise<void> => {
  if (!Number.isFinite(command.timeoutSeconds) || command.timeoutSeconds <= 0)
    throw new Refusal("--timeout is a number of seconds, more than zero");
  const report =
    command.report ??
    ((line: string) => void process.stdout.write(`${line}\n`));
  const url =
    command.oobi !== undefined
      ? command.oobi
      : await askWalletApp(command, report);
  const identifier = identifierOfOobi(url);
  const kel = selectKel(
    frameStream(await fetchAnswer(command, url)),
    identifier,
  );
  writeWhole(
    command.writeFile ??
      ((file, bytes) => writeFileSync(file, bytes, { flag: "wx" })),
    command.out,
    kel,
  );
  report(`wrote ${command.out}: the key event log of ${identifier}`);
};
