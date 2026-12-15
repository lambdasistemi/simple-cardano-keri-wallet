import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import * as C from "@emurgo/cardano-serialization-lib-nodejs";
import { koios } from "../src/chain/koios.js";
import type { ChainOutput } from "../src/chain/chain.js";
import { replayTransport, type Recording } from "../src/chain/transport.js";
import { representativeAsset } from "../src/checkpoint.js";
import { parameters, walletAddress, checkpointAsset } from "./support/world.js";

// The recorded answers are read here exactly as the file holds them: nothing is rewritten for the wallet the parameters name, so a
// recording of another registry, or of a registry under another naming, cannot pass as the wallet's.

const root = new URL("../../../", import.meta.url);
const raw = readFileSync(
  new URL("fixtures/preprod/recordings/wallet-v1.json", root),
  "utf8",
);

/** What the recording says about the wallet's checkpoint and outputs, or why it says nothing. */
const readRecording = async (
  text: string,
  asset: { policy: string; name: string },
): Promise<{ holder: ChainOutput; wallet: ChainOutput[] }> => {
  const chain = koios(replayTransport(JSON.parse(text) as Recording));
  const [holder] = await chain
    .holdersOf(asset.policy, asset.name)
    .catch((error: Error) => {
      throw new Error(
        `the recording holds no answer about the asset ${asset.policy}.${asset.name}: ${error.message}`,
      );
    });
  assert.ok(
    holder,
    `the recording holds no output of the asset ${asset.policy}.${asset.name}`,
  );
  const wallet = await chain.outputsAt(walletAddress);
  return { holder, wallet };
};

test("the recorded holder carries the representative asset that the wallet's parameters derive, and the recorded wallet address is the one the script and the parameters give", async () => {
  const { holder, wallet } = await readRecording(
    raw,
    representativeAsset(parameters),
  );
  const held = holder.assets.find((a) => a.policy === checkpointAsset.policy);
  assert.ok(
    held,
    "the recorded holder carries no asset of the registry's policy",
  );
  assert.equal(held.name, checkpointAsset.name);
  assert.ok(
    wallet.length > 0,
    "the recording holds no output at the wallet address",
  );
});

test("a recording whose asset name is one character off is not the wallet's", async () => {
  const name = checkpointAsset.name;
  const off = name.slice(0, -1) + (name.endsWith("0") ? "1" : "0");
  assert.ok(
    raw.includes(name),
    "the recording does not name the asset it is checked for",
  );
  await assert.rejects(
    readRecording(raw.replaceAll(name, off), representativeAsset(parameters)),
  );
});

test("the checkpoint fixture is the output the recording holds for the checkpoint, field for field", async () => {
  const { holder } = await readRecording(raw, representativeAsset(parameters));
  const named = `checkpoint-${holder.reference.transactionId.slice(0, 8)}-${holder.reference.index}.json`;
  const files = readdirSync(new URL("fixtures/preprod/", root));
  assert.ok(
    files.includes(named),
    `no fixture ${named} among ${files.join(", ")}`,
  );
  const fixture = JSON.parse(
    readFileSync(new URL(`fixtures/preprod/${named}`, root), "utf8"),
  ) as {
    address: string;
    value: string;
    assets: { policy_id: string; asset_name: string; quantity: string }[];
    datum: unknown;
  };
  assert.equal(fixture.address, holder.address);
  assert.equal(fixture.value, holder.lovelace.toString());
  assert.deepEqual(
    fixture.assets.map((a) => [a.policy_id, a.asset_name, a.quantity]),
    holder.assets.map((a) => [a.policy, a.name, a.quantity.toString()]),
  );
  assert.deepEqual(
    fixture.datum,
    JSON.parse(
      C.PlutusData.from_hex(holder.datum!).to_json(
        C.PlutusDatumSchema.DetailedSchema,
      ),
    ),
  );
});
