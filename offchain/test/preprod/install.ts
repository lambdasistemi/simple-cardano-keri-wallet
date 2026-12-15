#!/usr/bin/env node
//// Tool, not a guarantee: puts the files of a finished scripted run where the repository keeps them: the record and the chain's answers
//// for it, the recording of what the program asks of the chain, the checkpoint fixture cut from that recording, and the list the user
//// guide shows, written from the record. usage: install WORK-FOLDER REPOSITORY

import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { listedIn, marker, render } from "../support/preprod-record.js";
import type { ChainAnswers, PreprodRecord } from "../support/preprod-record.js";

const [work, repository] = process.argv.slice(2);
if (!work || !repository)
  throw new Error("usage: install WORK-FOLDER REPOSITORY");
const json = <T>(path: string): T =>
  JSON.parse(readFileSync(path, "utf8")) as T;

const record = json<PreprodRecord>(join(work, "preprod-spend.json"));
const chain = json<ChainAnswers>(join(work, "preprod-spend-chain.json"));
const evidence = join(repository, "docs/evidence");
copyFileSync(
  join(work, "preprod-spend.json"),
  join(evidence, "preprod-spend.json"),
);
copyFileSync(
  join(work, "preprod-spend-chain.json"),
  join(evidence, "preprod-spend-chain.json"),
);
copyFileSync(
  join(work, "wallet-v1.json"),
  join(repository, "fixtures/preprod/recordings/wallet-v1.json"),
);

// the checkpoint fixture is the provider's answer for the holder of the checkpoint's asset, the fields the tests read, as it gave them
type Holder = {
  tx_hash: string;
  tx_index: number;
  address: string;
  value: string;
  asset_list: { policy_id: string; asset_name: string; quantity: string }[];
  inline_datum: { value: unknown };
};
const recording = json<{
  entries: { request: { path: string }; response: { body: unknown } }[];
}>(join(work, "wallet-v1.json"));
const [holder] = recording.entries.find(
  (e) => e.request.path === "/asset_utxos",
)!.response.body as Holder[];
if (!holder) throw new Error("the recording holds no checkpoint");
writeFileSync(
  join(
    repository,
    `fixtures/preprod/checkpoint-${holder.tx_hash.slice(0, 8)}-${holder.tx_index}.json`,
  ),
  JSON.stringify(
    {
      address: holder.address,
      value: holder.value,
      assets: holder.asset_list.map((a) => ({
        policy_id: a.policy_id,
        asset_name: a.asset_name,
        quantity: a.quantity,
      })),
      datum: holder.inline_datum.value,
    },
    null,
    2,
  ) + "\n",
);

// the list of the guide
const guideFile = join(repository, "docs/user-guide.md");
const guide = readFileSync(guideFile, "utf8");
const shown = listedIn(guide);
if (shown === undefined) throw new Error("the guide has no marker line yet");
const at = guide.indexOf(marker) + marker.length;
const lines = guide.slice(at).split("\n");
const first = lines.findIndex((l) => l.trim() !== "");
writeFileSync(
  guideFile,
  guide.slice(0, at) +
    "\n\n" +
    render(record, chain).join("\n") +
    "\n" +
    lines.slice(first + shown.length).join("\n"),
);
console.log(
  `installed ${record.transactions.length} transactions, checkpoint ${holder.tx_hash}#${holder.tx_index}`,
);
