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

export class KelRefusal extends Refusal {
  constructor(
    readonly reason: KelReason,
    detail: string,
  ) {
    super(`${reason}: ${detail}`);
  }
}
