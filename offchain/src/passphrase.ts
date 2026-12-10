import { readFileSync } from "node:fs";
import { Refusal } from "./refusal.js";

/** One line from an open descriptor, or typed on the terminal with the echo off. The passphrase is never an argument. */
export const readPassphrase = async (
  descriptor: string | undefined,
): Promise<string> => {
  if (descriptor !== undefined) {
    const fd = Number(descriptor);
    if (!Number.isInteger(fd) || fd < 3)
      throw new Refusal(
        `--passphrase-fd ${descriptor}: name an open descriptor of 3 or more`,
      );
    let text: string;
    try {
      text = readFileSync(fd, "utf8");
    } catch {
      throw new Refusal(
        `--passphrase-fd ${fd}: that descriptor is not open for reading`,
      );
    }
    const line = text.split("\n")[0]!.replace(/\r$/, "");
    if (line === "")
      throw new Refusal(`--passphrase-fd ${fd} gave an empty passphrase`);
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
