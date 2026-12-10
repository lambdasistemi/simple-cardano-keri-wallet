#!/usr/bin/env node
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { aikenModule } from "./aiken-module.js";
import { differing, generateVectors, type VectorFiles } from "./generate.js";

const usage = `Usage:
  vectors generate --blueprint <plutus.json> --out <directory>
  vectors check    --blueprint <plutus.json> --dir <directory>
  vectors aiken    --vectors <directory> --fixtures <directory>   (writes the Aiken module to standard output)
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

const read = (directory: string): VectorFiles =>
  Object.fromEntries(
    readdirSync(directory)
      .filter((name) => /^[a-z-]+-v\d+\.json$/.test(name))
      .map((name) => [name, readFileSync(join(directory, name), "utf8")]),
  );

const [command, ...rest] = process.argv.slice(2);
const o = options(rest);

if (command === "generate") {
  const files = generateVectors(compiledCode(need(o, "blueprint")));
  mkdirSync(need(o, "out"), { recursive: true });
  for (const [name, content] of Object.entries(files))
    writeFileSync(join(need(o, "out"), name), content);
  process.stdout.write(`wrote ${Object.keys(files).length} vector files\n`);
} else if (command === "check") {
  const generated = generateVectors(compiledCode(need(o, "blueprint")));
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
} else if (command === "aiken") {
  const vectors = need(o, "vectors");
  const fixtures = need(o, "fixtures");
  const json = (path: string) => JSON.parse(readFileSync(path, "utf8"));
  const walletAddress = json(join(vectors, "wallet-address-v1.json"));
  process.stdout.write(
    aikenModule({
      signedText: json(join(vectors, "signed-text-v1.json")),
      redeemer: json(join(vectors, "redeemer-v1.json")),
      walletAddress,
      checkpoint: json(join(fixtures, "checkpoint-43515e75-0.json")),
      signedPayload: json(join(fixtures, "signed-payload.json")),
      preprodParameters: walletAddress.vectors[0].parameters,
    }),
  );
} else {
  process.stderr.write(usage);
  process.exitCode = 2;
}
