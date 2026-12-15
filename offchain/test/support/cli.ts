import { spawn } from "node:child_process";
import { closeSync, mkdtempSync, openSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parameters } from "./world.js";

const cli = fileURLToPath(new URL("../../src/cli.js", import.meta.url));

export type Run = { status: number | null; stdout: string; stderr: string };

/** A folder to run from, with whatever settings files a test wants in it. */
export const folder = (files: Record<string, unknown> = {}): string => {
  const dir = mkdtempSync(join(tmpdir(), "sckw-cli-"));
  for (const [name, content] of Object.entries(files))
    writeFileSync(
      join(dir, name),
      typeof content === "string" ? content : JSON.stringify(content),
    );
  return dir;
};

/** The wallet settings of the recorded preprod wallet, as the user writes them in `sckw.json`. */
export const walletFile = (
  changes: Record<string, unknown> = {},
): Record<string, unknown> => ({
  identifier: parameters.identifier,
  "state-policy": parameters.statePolicy,
  seed: `${parameters.seed.transactionId}#${parameters.seed.index}`,
  "checkpoint-credential": parameters.checkpointCredential,
  "window-milliseconds": parameters.windowMilliseconds,
  "application-policy": parameters.applicationPolicy,
  "attestation-policy": parameters.attestationPolicy,
  "attestation-window-minutes": parameters.attestationWindowMinutes,
  ...changes,
});

/** Run the program as a user does: a folder, arguments, a clean environment and, if given, a passphrase on a descriptor. */
export const sckw = async (
  args: string[],
  options: {
    cwd: string;
    env?: Record<string, string>;
    passphrase?: string;
    /** Give the passphrase on a pipe whose writer stays open after the line, as a parent that waits for the program does. */
    writerStaysOpen?: boolean;
    /** Arguments for node itself, before the program's: a module to preload, say. */
    nodeArgs?: string[];
  } = { cwd: "." },
): Promise<Run> => {
  const stdio: ("ignore" | "pipe" | number)[] = ["ignore", "pipe", "pipe"];
  let descriptor: number | undefined;
  if (options.passphrase !== undefined && options.writerStaysOpen) {
    stdio.push("pipe");
  } else if (options.passphrase !== undefined) {
    const file = join(mkdtempSync(join(tmpdir(), "sckw-pass-")), "passphrase");
    writeFileSync(file, `${options.passphrase}\n`, { mode: 0o600 });
    descriptor = openSync(file, "r");
    stdio.push(descriptor);
  }
  const child = spawn(
    process.execPath,
    [...(options.nodeArgs ?? []), cli, ...args],
    {
      cwd: options.cwd,
      stdio,
      env: {
        PATH: process.env.PATH ?? "",
        HOME: options.cwd,
        SCKW_BLUEPRINT: process.env.SCKW_BLUEPRINT ?? "",
        ...options.env,
      },
    },
  );
  let stdout = "";
  let stderr = "";
  child.stdout!.setEncoding("utf8").on("data", (d: string) => (stdout += d));
  child.stderr!.setEncoding("utf8").on("data", (d: string) => (stderr += d));
  if (options.passphrase !== undefined && options.writerStaysOpen)
    (child.stdio[3] as import("node:stream").Writable).write(
      `${options.passphrase}\n`,
    );
  const hung = setTimeout(() => child.kill("SIGKILL"), 30_000);
  const status = await new Promise<number | null>((done) =>
    child.on("close", (code, signal) => done(signal === null ? code : -1)),
  );
  clearTimeout(hung);
  if (descriptor !== undefined) closeSync(descriptor);
  return { status, stdout, stderr };
};
