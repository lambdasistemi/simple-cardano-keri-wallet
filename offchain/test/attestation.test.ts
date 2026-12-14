import assert from "node:assert/strict";
import { test } from "node:test";
import { attestedAt, findAttestation } from "../src/attestation.js";
import type { Chain, ChainOutput } from "../src/chain/chain.js";
import { koios } from "../src/chain/koios.js";
import { replayTransport, type Recording } from "../src/chain/transport.js";
import { hex } from "../src/layouts/bytes.js";
import {
  constr,
  encodePlutusData,
  type PlutusData,
} from "../src/layouts/plutus-data.js";

// The facts record of an attestation: ten fields, the instant it states ninth.
const record = (stated: bigint, extra: PlutusData[] = []): PlutusData =>
  constr(
    0,
    Uint8Array.of(1),
    Uint8Array.of(2),
    Uint8Array.of(3),
    1n,
    Uint8Array.of(4),
    1n,
    constr(0, [Uint8Array.of(5)], constr(0, 1n)),
    constr(0, [Uint8Array.of(6)], constr(0, 1n)),
    stated,
    1n,
    ...extra,
  );

const output = (datum?: PlutusData, index = 0): ChainOutput => ({
  reference: { transactionId: "ab".repeat(32), index },
  address: "addr_test1vqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq9nnp9y",
  lovelace: 2_000_000n,
  assets: [],
  ...(datum === undefined ? {} : { datum: hex(encodePlutusData(datum)) }),
});

test("the instant an attestation states is the ninth field of its facts record", () => {
  assert.equal(
    attestedAt(output(record(1_796_918_810_000n))),
    1_796_918_810_000,
  );
  assert.equal(attestedAt(output(record(0n))), 0);
  assert.equal(attestedAt(output(record(7n))), 7);
});

test("an output whose datum is not a ten-field record has no attestation", () => {
  assert.equal(attestedAt(output()), undefined);
  assert.equal(attestedAt(output(1n)), undefined);
  assert.equal(attestedAt(output(constr(0, 1n, 2n))), undefined);
  assert.equal(attestedAt(output(record(5n, [1n]))), undefined);
  assert.equal(attestedAt({ ...output(), datum: "zz" }), undefined);
  // the ninth field must be a number
  assert.equal(
    attestedAt(
      output(
        constr(0, ...Array.from({ length: 8 }, () => 1n), Uint8Array.of(1), 1n),
      ),
    ),
    undefined,
  );
});

const chainHolding = (held: ChainOutput[]): Chain =>
  ({ holdersOfPolicy: async () => held }) as unknown as Chain;

test("the attestation found is the first output of the policy whose datum is a facts record", async () => {
  const bare = output(undefined, 0);
  const first = output(record(10n), 1);
  const second = output(record(20n), 2);
  assert.equal(
    await findAttestation(chainHolding([bare, first, second]), "00".repeat(28)),
    first,
  );
  assert.equal(
    await findAttestation(chainHolding([bare]), "00".repeat(28)),
    undefined,
  );
  assert.equal(
    await findAttestation(chainHolding([]), "00".repeat(28)),
    undefined,
  );
});

const policy = "a7".repeat(28);
const row = (name: string, index: number) => ({
  tx_hash: "cd".repeat(32),
  tx_index: index,
  address: "addr_test1vqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq9nnp9y",
  value: "2000000",
  asset_list: [{ policy_id: policy, asset_name: name, quantity: "1" }],
  inline_datum: { bytes: hex(encodePlutusData(record(9n))) },
});

test("the holders of a policy are the outputs of every asset name the provider lists under it", async () => {
  const recording: Recording = {
    version: 1,
    network: "preprod",
    entries: [
      {
        request: {
          method: "GET",
          path: `/policy_asset_list?_asset_policy=${policy}`,
        },
        response: {
          status: 200,
          body: [{ asset_name: "aa" }, { asset_name: "bb" }],
        },
      },
      {
        request: {
          method: "POST",
          path: "/asset_utxos",
          body: {
            _asset_list: [
              [policy, "aa"],
              [policy, "bb"],
            ],
            _extended: true,
          },
        },
        response: { status: 200, body: [row("aa", 0), row("bb", 1)] },
      },
      {
        request: {
          method: "GET",
          path: `/policy_asset_list?_asset_policy=${"b8".repeat(28)}`,
        },
        response: { status: 200, body: [] },
      },
    ],
  };
  const chain = koios(replayTransport(recording));
  const held = await chain.holdersOfPolicy(policy);
  assert.deepEqual(
    held.map((o) => [o.reference.index, o.assets[0]!.name, attestedAt(o)]),
    [
      [0, "aa", 9],
      [1, "bb", 9],
    ],
  );
  // a policy with no asset has no holders, and no second request is made
  assert.deepEqual(await chain.holdersOfPolicy("b8".repeat(28)), []);
});
