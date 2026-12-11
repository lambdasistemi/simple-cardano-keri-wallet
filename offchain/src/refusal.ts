/** The program stops, saying in one line what is wrong and what to do. Status 1. */
export class Refusal extends Error {
  readonly status = 1;
}

/** The command line itself is wrong. Status 2. */
export class UsageError extends Error {
  readonly status = 2;
}

/** Why `sckw kel` stops; each reason is one line for the person, and the program writes nothing at `--out`. */
export type KelReason =
  | "no-inception"
  | "delegated"
  | "out-of-sequence"
  | "unframeable-stream"
  | "fetch-failed"
  | "no-oobi-url"
  | "identifier-mismatch";

/** What ends or rewrites a line when printed: any control character, and the separators of lines and paragraphs. */
const unprintable = new RegExp(
  "[\\p{Cc}" + String.fromCharCode(0x2028, 0x2029) + "]",
  "gu",
);

/** The text on one line: each character that would break or rewrite the line is written as its escape, `\\u000a` for a line feed. */
export const oneLine = (text: string): string =>
  text.replace(
    unprintable,
    (c) => `\\u${c.codePointAt(0)!.toString(16).padStart(4, "0")}`,
  );

/** A refusal of `sckw kel`; whatever it quotes from an answer, an address or a wallet app, its message is one line. */
export class KelRefusal extends Refusal {
  constructor(
    readonly reason: KelReason,
    detail: string,
  ) {
    super(oneLine(`${reason}: ${detail}`));
  }
}
