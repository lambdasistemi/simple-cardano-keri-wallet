import { readSync } from "node:fs";
import { Refusal } from "./refusal.js";

/** Bytes up to the first newline, taken one at a time so that nothing past the line is consumed and the writer need not close. */
const readFirstLine = (fd: number): string | undefined => {
  const bytes: number[] = [];
  const one = Buffer.alloc(1);
  for (;;) {
    let n: number;
    try {
      n = readSync(fd, one, 0, 1, null);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EAGAIN") continue;
      if ((error as NodeJS.ErrnoException).code === "EOF") break;
      return undefined;
    }
    if (n === 0 || one[0] === 0x0a) break;
    bytes.push(one[0]!);
  }
  return Buffer.from(bytes).toString("utf8").replace(/\r$/, "");
};

/** One line from an open descriptor, or typed on the terminal with the echo off. The passphrase is never an argument. */
export const readPassphrase = async (
  descriptor: string | undefined,
): Promise<string> => {
  if (descriptor !== undefined) {
    // What was given here may be a passphrase typed into the wrong option: no refusal prints it.
    const fd = /^[0-9]+$/.test(descriptor) ? Number(descriptor) : -1;
    if (!Number.isSafeInteger(fd) || fd < 3)
      throw new Refusal(
        "--passphrase-fd takes the number of an open descriptor, 3 or more, that holds the passphrase",
      );
    const line = readFirstLine(fd);
    if (line === undefined)
      throw new Refusal(
        "--passphrase-fd: that descriptor is not open for reading",
      );
    if (line === "")
      throw new Refusal(
        "--passphrase-fd: the descriptor gave an empty passphrase",
      );
    return line;
  }
  const input = process.stdin;
  if (!input.isTTY)
    throw new Refusal(
      "no terminal to type the passphrase on: name the descriptor it is on with --passphrase-fd N",
    );
  process.stderr.write("vault passphrase: ");
  return new Promise<string>((done, fail) => {
    let typed = "";
    input.setRawMode(true);
    input.resume();
    input.setEncoding("utf8");
    const finish = (then: () => void) => {
      input.setRawMode(false);
      input.pause();
      input.removeListener("data", onData);
      process.stderr.write("\n");
      then();
    };
    const onData = (chunk: string) => {
      for (const c of chunk) {
        if (c === "\r" || c === "\n")
          return finish(() =>
            typed === ""
              ? fail(new Refusal("the passphrase is empty"))
              : done(typed),
          );
        if (c === "\u0003")
          return finish(() =>
            fail(new Refusal("interrupted while asking for the passphrase")),
          );
        if (c === "\u007f" || c === "\b") typed = typed.slice(0, -1);
        else typed += c;
      }
    };
    input.on("data", onData);
  });
};
