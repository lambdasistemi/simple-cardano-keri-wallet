import assert from "node:assert/strict";
import { test } from "node:test";
import * as C from "@emurgo/cardano-serialization-lib-nodejs";
import {
  attestedAt,
  chooseAttestation,
  findAttestations,
  judgeAttestation,
  refusalLines,
  type Context,
  type Found,
} from "../src/attestation.js";
import { registryName } from "../src/checkpoint.js";
import { validityWindowSlots } from "../src/transactions.js";
import { testSigner } from "../src/vectors/signer.js";
import { keyedBy } from "./support/datum.js";
import {
  attestationOf,
  parameters,
  recordedCheckpoint,
} from "./support/world.js";
import type { Chain, ChainOutput } from "../src/chain/chain.js";
import { koios } from "../src/chain/koios.js";
import { replayTransport, type Recording } from "../src/chain/transport.js";
import { hex, utf8 } from "../src/layouts/bytes.js";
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

// ------------------------------------------------------------------ finding the attestations of this registry and identifier

const chainHolding = (held: ChainOutput[]): Chain =>
  ({ holdersOfPolicy: async () => held }) as unknown as Chain;

const registry = registryName(parameters);
const aid = hex(utf8(parameters.identifier));
const attestationPolicy = parameters.attestationPolicy;

const minute = 60_000;
const now = 1_800_000_000_000;

const checkpoint = async (): Promise<ChainOutput> => recordedCheckpoint();
const contextOf = async (of?: ChainOutput): Promise<Context> => ({
  policy: attestationPolicy,
  registry,
  checkpoint: (of ?? (await checkpoint())).datum!,
});

const referenceKey = (o: ChainOutput): string =>
  `${o.reference.transactionId}#${o.reference.index}`;

test("the attestations found are those of the policy whose facts name this registry and this identifier, and nothing else", async () => {
  const c = await checkpoint();
  const good = attestationOf(c, now - minute, undefined, { index: 1 });
  const goodToo = attestationOf(c, now - 2 * minute, undefined, { index: 2 });
  const otherRegistry = attestationOf(c, now - minute, undefined, {
    index: 3,
    registry: "b8".repeat(32),
  });
  const otherIdentifier = attestationOf(c, now - minute, undefined, {
    index: 4,
    identifier: utf8("EOtherIdentifierOfAnotherIdentityXXXXXXXXXX"),
  });
  const notNamedByItsFacts = attestationOf(c, now - minute, undefined, {
    index: 5,
    tokenName: "ee".repeat(32),
  });
  const otherDomain = attestationOf(c, now - minute, undefined, {
    index: 6,
    domain: "cardano-keri/freshness-attestation/v0",
  });
  const { datum: _datum, ...bare } = attestationOf(c, now);
  const found = await findAttestations(
    chainHolding([
      otherRegistry,
      good,
      otherIdentifier,
      notNamedByItsFacts,
      otherDomain,
      { ...bare, reference: { ...bare.reference, index: 7 } } as ChainOutput,
      goodToo,
    ]),
    attestationPolicy,
    registry,
    aid,
  );
  assert.deepEqual(found.map((f) => referenceKey(f.output)).sort(), [
    referenceKey(good),
    referenceKey(goodToo),
  ]);
  for (const f of found) {
    assert.equal(f.facts.registry, registry);
    assert.equal(f.facts.aid, aid);
  }
});

test("none are found when the policy holds no output, or when none of its outputs is an attestation of this identifier", async () => {
  assert.deepEqual(
    await findAttestations(chainHolding([]), attestationPolicy, registry, aid),
    [],
  );
  const c = await checkpoint();
  assert.deepEqual(
    await findAttestations(
      chainHolding([
        attestationOf(c, now, undefined, { registry: "b8".repeat(32) }),
      ]),
      attestationPolicy,
      registry,
      aid,
    ),
    [],
  );
});

// ------------------------------------------------------------------ choosing one, judged at the upper bound the transaction will have

const window = parameters.attestationWindowMinutes;
const others = testSigner(11);

const foundAt = async (
  statedMilliseconds: number,
  index: number,
  of?: ChainOutput,
): Promise<Found> => {
  const c = of ?? (await checkpoint());
  const output = attestationOf(c, statedMilliseconds, undefined, { index });
  const [found] = await findAttestations(
    chainHolding([output]),
    attestationPolicy,
    registry,
    aid,
  );
  assert.ok(found, "the attestation made for the test is found");
  return found;
};

test("of several attestations the script would accept, the one stated latest is chosen, and its upper bound is the end of the window or of the validity, the earlier", async () => {
  const context = await contextOf();
  const older = await foundAt(now - 5 * minute, 1);
  const newer = await foundAt(now - 1 * minute, 2);
  const chosen = chooseAttestation([older, newer], context, window, now);
  assert.equal(chosen.kind, "chosen");
  assert.ok(chosen.kind === "chosen");
  assert.equal(referenceKey(chosen.found.output), referenceKey(newer.output));
  assert.equal(
    chosen.upperMilliseconds,
    Math.min(
      now + validityWindowSlots * 1000 - 1,
      now - 1 * minute + window * minute,
    ),
  );
  // one stated a second ago ends with its window, which is shorter than the validity
  const young = chooseAttestation(
    [await foundAt(now - 1000, 3)],
    context,
    window,
    now,
  );
  assert.ok(young.kind === "chosen");
  assert.equal(young.upperMilliseconds, now - 1000 + window * minute);
  // one dated ahead of the tip, as a clock that runs fast would state it, ends with the validity
  const ahead = chooseAttestation(
    [await foundAt(now + 10 * minute, 4)],
    context,
    window,
    now,
  );
  assert.ok(ahead.kind === "chosen");
  assert.equal(ahead.upperMilliseconds, now + validityWindowSlots * 1000 - 1);
  // the script judges the chosen attestation accepted at the upper bound, and too old one instant later
  assert.equal(
    judgeAttestation(chosen.found, context, window, chosen.upperMilliseconds),
    "accepted",
  );
});

test("an attestation is judged at the last instant of the shortest transaction that can be built, one slot after the tip", async () => {
  const context = await contextOf();
  // the window ends exactly at the last instant of a transaction valid for one slot: accepted
  const edge = await foundAt(now + 999 - window * minute, 1);
  const edgeChosen = chooseAttestation([edge], context, window, now);
  assert.ok(edgeChosen.kind === "chosen");
  assert.equal(edgeChosen.upperMilliseconds, now + 999);
  // one millisecond earlier no transaction fits: too old, though the attestation is within its window now
  const past = await foundAt(now + 998 - window * minute, 2);
  const refused = chooseAttestation([past], context, window, now);
  assert.ok(refused.kind === "refused");
  assert.deepEqual(
    refused.reasons.map((r) => r.kind),
    ["too-old"],
  );
});

test("an attestation of another state, of the state before an advance, is refused as such, and none at all is refused as none", async () => {
  const c = await checkpoint();
  const context = await contextOf();
  const before = await foundAt(now - minute, 1, keyedBy(c, others.publicKey));
  const advanced = chooseAttestation([before], context, window, now);
  assert.ok(advanced.kind === "refused");
  assert.deepEqual(
    advanced.reasons.map((r) => r.kind),
    ["another-state"],
  );
  const none = chooseAttestation([], context, window, now);
  assert.ok(none.kind === "refused");
  assert.deepEqual(
    none.reasons.map((r) => r.kind),
    ["none"],
  );
});

test("an attestation older than the window is refused naming its age; every reason is given, one per kind, and a fresh one among them is chosen", async () => {
  const c = await checkpoint();
  const context = await contextOf();
  const old = await foundAt(now - (window + 2) * minute, 1);
  const before = await foundAt(now - minute, 2, keyedBy(c, others.publicKey));
  const refused = chooseAttestation([old, before], context, window, now);
  assert.ok(refused.kind === "refused");
  assert.deepEqual(refused.reasons.map((r) => r.kind).sort(), [
    "another-state",
    "too-old",
  ]);
  const tooOld = refused.reasons.find((r) => r.kind === "too-old")!;
  assert.ok(tooOld.kind === "too-old");
  assert.equal(tooOld.ageMilliseconds, (window + 2) * minute);
  const lines = refusalLines(refused, window);
  assert.equal(lines.length, 2);
  assert.ok(
    lines.every((l) => !l.includes("\n")),
    "one line per reason",
  );
  assert.ok(
    lines.some((l) =>
      new RegExp(`${window + 2} minutes old.*${window} minutes`).test(l),
    ),
    lines.join("\n"),
  );
  assert.ok(lines.some((l) => /another state/.test(l)));
  assert.ok(lines.every((l) => /ckeri attestation mint/.test(l)));
  const fresh = await foundAt(now - minute, 3);
  const chosen = chooseAttestation([old, before, fresh], context, window, now);
  assert.ok(chosen.kind === "chosen");
  assert.equal(referenceKey(chosen.found.output), referenceKey(fresh.output));
});

test("with no attestation at all the one line names the minting command", () => {
  const lines = refusalLines(
    { kind: "refused", reasons: [{ kind: "none" }] },
    15,
  );
  assert.equal(lines.length, 1);
  assert.match(lines[0]!, /no attestation/);
  assert.match(lines[0]!, /ckeri attestation mint/);
});

test("a holder of the policy whose datum cannot be read as facts never stops the search for the one that can", async () => {
  const c = await checkpoint();
  const good = attestationOf(c, now - minute, undefined, { index: 2 });
  // the same record with a Plutus map where the threshold of the current keys stands
  const json = JSON.parse(
    C.PlutusData.from_hex(good.datum!).to_json(
      C.PlutusDatumSchema.DetailedSchema,
    ),
  );
  json.fields[6].fields[1] = { map: [{ k: { int: 1 }, v: { int: 2 } }] };
  const odd: ChainOutput = {
    ...good,
    reference: { ...good.reference, index: 1 },
    datum: C.PlutusData.from_json(
      JSON.stringify(json),
      C.PlutusDatumSchema.DetailedSchema,
    ).to_hex(),
  };
  const found = await findAttestations(
    chainHolding([odd, good]),
    attestationPolicy,
    registry,
    aid,
  );
  assert.deepEqual(
    found.map((f) => referenceKey(f.output)),
    [referenceKey(good)],
  );
});
