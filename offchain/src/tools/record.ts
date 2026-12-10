#!/usr/bin/env node
//// TOOL: captures what the program asks of the chain into a recording. Used by hand to refresh fixtures;
//// no check cites a live answer, and no command of `sckw` calls it.

import { koios } from "../chain/koios.js";
import { recordingTransport } from "../chain/recording.js";
import { httpTransport } from "../chain/transport.js";

const [url, out, ...rest] = process.argv.slice(2);
if (!url || !out) {
  process.stderr.write(
    "usage: record KOIOS-URL OUT.json [--address ADDRESS]... [--asset POLICY.NAME]... [--transaction ID]...\n",
  );
  process.exit(2);
}

const { transport, save } = recordingTransport(httpTransport(url), "preprod");
const chain = koios(transport);
await chain.tip();
await chain.parameters();
for (let at = 0; at < rest.length; at += 2) {
  const flag = rest[at];
  const value = rest[at + 1] ?? "";
  if (flag === "--address") await chain.outputsAt(value);
  else if (flag === "--asset") {
    const [policy = "", name = ""] = value.split(".");
    await chain.holdersOf(policy, name);
  } else if (flag === "--transaction") await chain.confirmations(value);
  else throw new Error(`unknown flag ${flag}`);
}
save(out);
