/** The program stops, saying in one line what is wrong and what to do. Status 1. */
export class Refusal extends Error {
  readonly status = 1;
}

/** The command line itself is wrong. Status 2. */
export class UsageError extends Error {
  readonly status = 2;
}
