#!/usr/bin/env node
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { prefixState, symbolTables } from "../layouts/bech32.js";
import { hex } from "../layouts/bytes.js";
import { aikenModule } from "./aiken-module.js";
import { aboveCeiling, branchCosts, ceiling, type Report } from "./cost.js";
import { differing, generateVectors, type VectorFiles } from "./generate.js";

const usage = `Usage:
  vectors generate --blueprint <plutus.json> --costs <report.json> --out <directory>
  vectors check    --blueprint <plutus.json> --costs <report.json> --dir <directory>
  vectors cost     --costs <report.json>   (fails when the signed branch costs more than half of preprod's limits)
  vectors aiken    --vectors <directory> --fixtures <directory>   (writes the Aiken module of the vectors to standard output)
  vectors tables                                                  (writes the Aiken module of the bech32 tables to standard output)
`;

const options = (args: string[]): Record<string, string> => {
  const found: Record<string, string> = {};
  for (let i = 0; i < args.length; i += 2) {
    const name = args[i];
    const value = args[i + 1];
    if (!name?.startsWith("--") || value === undefined) throw new Error(usage);
    found[name.slice(2)] = value;
  }
  return found;
};

const need = (o: Record<string, string>, name: string): string => {
  const value = o[name];
  if (value === undefined) throw new Error(`missing --${name}\n${usage}`);
  return value;
};

const compiledCode = (blueprintPath: string): string => {
  const blueprint = JSON.parse(readFileSync(blueprintPath, "utf8")) as {
    validators: { title: string; compiledCode: string }[];
  };
  const spend = blueprint.validators.find(
    (v) => v.title === "wallet.wallet.spend",
  );
  if (spend === undefined)
    throw new Error("the blueprint has no wallet.wallet.spend");
  return spend.compiledCode;
};

const costReport = (path: string): Report =>
  JSON.parse(readFileSync(path, "utf8")) as Report;

const read = (directory: string): VectorFiles =>
  Object.fromEntries(
    readdirSync(directory)
      .filter((name) => /^[a-z-]+-v\d+\.json$/.test(name))
      .map((name) => [name, readFileSync(join(directory, name), "utf8")]),
  );

const [command, ...rest] = process.argv.slice(2);
const o = options(rest);

if (command === "generate") {
  const files = generateVectors(
    compiledCode(need(o, "blueprint")),
    costReport(need(o, "costs")),
  );
  mkdirSync(need(o, "out"), { recursive: true });
  for (const [name, content] of Object.entries(files))
    writeFileSync(join(need(o, "out"), name), content);
  process.stdout.write(`wrote ${Object.keys(files).length} vector files\n`);
} else if (command === "check") {
  const generated = generateVectors(
    compiledCode(need(o, "blueprint")),
    costReport(need(o, "costs")),
  );
  const committed = read(need(o, "dir"));
  if (Object.keys(committed).length === 0)
    throw new Error("the directory holds no vector file");
  const stale = differing(committed, generated);
  if (stale.length > 0) {
    process.stderr.write(
      `vectors differ from the code that generates them: ${stale.join(", ")}\n`,
    );
    process.exitCode = 1;
  } else {
    process.stdout.write(
      `${Object.keys(generated).length} vector files are what the code generates\n`,
    );
  }
} else if (command === "cost") {
  const costs = branchCosts(costReport(need(o, "costs")));
  for (const c of costs) {
    process.stdout.write(
      `${c.branch}: ${c.harness.memory} memory, ${c.harness.steps} steps in the harness; ${c.script.memory} memory, ${c.script.steps} steps beyond building the transaction\n`,
    );
  }
  if (aboveCeiling(costs, { memory: 1, steps: 1 }).length === 0) {
    process.stderr.write(
      "the cost check cannot fail: a ceiling of one is not exceeded\n",
    );
    process.exitCode = 1;
  } else if (aboveCeiling(costs).length > 0) {
    process.stderr.write(
      `the signed branch costs more than ${ceiling.memory} memory or ${ceiling.steps} steps\n`,
    );
    process.exitCode = 1;
  } else {
    process.stdout.write(
      `the signed branch is within ${ceiling.memory} memory and ${ceiling.steps} steps\n`,
    );
  }
} else if (command === "aiken") {
  const vectors = need(o, "vectors");
  const fixtures = need(o, "fixtures");
  const json = (path: string) => JSON.parse(readFileSync(path, "utf8"));
  const walletAddress = json(join(vectors, "wallet-address-v1.json"));
  const parametersOf = (id: string) => {
    const found = walletAddress.vectors.find(
      (v: { id: string }) => v.id === id,
    );
    if (!found) throw new Error(`the address vectors hold no ${id}`);
    return found.parameters;
  };
  // the checkpoint of the earlier registry belongs with the real signature of its identity; the other one is the recorded registry's
  const earlier = "checkpoint-43515e75-0.json";
  const recorded = readdirSync(fixtures).filter(
    (name) => /^checkpoint-.*\.json$/.test(name) && name !== earlier,
  );
  if (recorded.length !== 1)
    throw new Error(
      `one recorded checkpoint is wanted besides ${earlier}, found ${recorded.length}`,
    );
  process.stdout.write(
    aikenModule({
      signedText: json(join(vectors, "signed-text-v1.json")),
      redeemer: json(join(vectors, "redeemer-v1.json")),
      walletAddress,
      checkpoint: json(join(fixtures, earlier)),
      signedPayload: json(join(fixtures, "signed-payload.json")),
      earlierParameters: parametersOf("preprod-earlier-registry"),
      recordedCheckpoint: json(join(fixtures, recorded[0]!)),
      preprodParameters: parametersOf("preprod-without-stake-part"),
    }),
  );
} else if (command === "tables") {
  const { xor, generator } = symbolTables();
  process.stdout
    .write(`//// GENERATED by the vector generator from the bech32 layout code. DO NOT EDIT.
//// The tables of the checksum: the exclusive or of two five-bit symbols, and the generator symbols selected by
//// the top symbol of the state.

pub const xor: ByteArray = #"${hex(xor)}"

pub const generator: ByteArray = #"${hex(generator)}"

// The checksum state after the prefix addr, and after the prefix addr_test.
pub const mainnet_state: ByteArray = #"${hex(Uint8Array.from(prefixState("addr")))}"

pub const testnet_state: ByteArray = #"${hex(Uint8Array.from(prefixState("addr_test")))}"
`);
} else {
  process.stderr.write(usage);
  process.exitCode = 2;
}
