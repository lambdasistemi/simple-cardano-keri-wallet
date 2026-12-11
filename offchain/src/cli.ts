#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { koios } from "./chain/koios.js";
import { httpGet, httpTransport } from "./chain/transport.js";
import { formatBalance, readBalance } from "./balance.js";
import {
  commandHelp,
  identity,
  overview,
  parseArguments,
  type Command,
} from "./options.js";
import { readPassphrase } from "./passphrase.js";
import { Refusal, UsageError } from "./refusal.js";
import { removeToken, resolveSettings } from "./settings.js";
import { openVault } from "./vault.js";

const version = (
  JSON.parse(
    readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
  ) as { version: string }
).version;
const commit = process.env.SCKW_COMMIT || "unknown";

/** From here on, whatever the program writes to its output or its error stream has the token taken out of it. */
const keepTokenOut = (token: string): void => {
  for (const stream of [process.stdout, process.stderr]) {
    const write = stream.write.bind(stream) as (...args: unknown[]) => boolean;
    stream.write = ((chunk: unknown, ...rest: unknown[]) =>
      write(
        typeof chunk === "string" ? removeToken(chunk, token) : chunk,
        ...rest,
      )) as typeof stream.write;
  }
};

const run = async (args: string[]): Promise<void> => {
  const parsed = parseArguments(args);
  if (parsed.version)
    return void process.stdout.write(`${identity(version, commit)}\n`);
  if (parsed.help) {
    process.stdout.write(
      parsed.command
        ? commandHelp(parsed.command, version, commit)
        : overview(version, commit),
    );
    return;
  }
  if (parsed.command === undefined) {
    process.stderr.write(overview(version, commit));
    process.exitCode = 2;
    return;
  }
  const command: Command = parsed.command;
  try {
    if (command === "kel") {
      const { runKel } = await import("./kel-command.js");
      await runKel({
        fetch: (url) => httpGet(url),
        oobi: parsed.values.get("--oobi"),
        out: parsed.values.get("--out")!,
        timeoutSeconds: Number(parsed.values.get("--timeout") ?? "600"),
      });
      return;
    }
    const settings = resolveSettings(parsed, process.env, process.cwd(), {
      vault: command === "pay",
    });
    if (settings.koiosToken !== undefined) keepTokenOut(settings.koiosToken);
    const vault =
      command === "pay"
        ? openVault(
            settings.vault!,
            await readPassphrase(parsed.values.get("--passphrase-fd")),
          )
        : undefined;
    const chain = koios(
      httpTransport(settings.koiosUrl, settings.koiosToken),
      (text) => removeToken(text, settings.koiosToken),
    );
    if (command === "balance") {
      process.stdout.write(
        formatBalance(await readBalance({ chain, wallet: settings.wallet })),
      );
      return;
    }
    const { runPay } = await import("./pay-command.js");
    await runPay({
      chain,
      vault: vault!,
      wallet: settings.wallet,
      networkMagic: settings.networkMagic,
      to: parsed.values.get("--to")!,
      amount: parsed.values.get("--amount")!,
      timeoutSeconds: Number(parsed.values.get("--timeout") ?? "600"),
    });
  } catch (error) {
    if (error instanceof Refusal)
      throw new Refusal(`sckw ${command}: ${error.message}`);
    throw error;
  }
};

try {
  await run(process.argv.slice(2));
} catch (error) {
  if (error instanceof UsageError) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 2;
  } else if (error instanceof Refusal) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  } else {
    const cause = error instanceof Error ? error.message : String(error);
    process.stderr.write(`sckw: ${cause.split("\n")[0]}\n`);
    process.exitCode = 1;
  }
}

// A payment leaves sockets of the wallet link and the provider behind; its work is done.
if (process.argv[2] === "pay" || process.argv[2] === "kel")
  process.exit(process.exitCode ?? 0);
