import assert from "node:assert/strict";
import { test } from "node:test";
import {
  attestationName,
  judgeAttestation,
  judgeWithin,
  verdicts,
  type Context,
  type Found,
  type Verdict,
} from "../src/attestation.js";
import type { ChainOutput } from "../src/chain/chain.js";
import { plutusDataFromHex } from "../src/layouts/plutus-data.js";
import { freshnessRows, type Row } from "./support/freshness-rows.js";

// The off-chain judgement gives the release's verdict on the release's own freshness rows. The rows are read out of the pinned
// release's vectors module and chosen by a predicate on their data; each verdict expected is the one the release's model recorded.

const release = freshnessRows();

/**
 * A row is run through the wallet's requirement (no minimum count of witnesses, a window) when its recorded verdict cannot depend on
 * the part of the requirement the wallet replaces: it has the establishment comparison and a requirement, and it is not refused for
 * too few witnesses, which the wallet's minimum of none never says. Every other verdict of the model is decided by clauses the
 * wallet's requirement shares with the row's: the clauses before the count, and the age against the same window.
 */
const wallets = (r: Row): boolean =>
  r.comparison === "establishment" &&
  r.requirement !== undefined &&
  r.expected !== "tooFewWitnesses";

const selected = release.rows.filter(wallets);

const outputOf = (row: Row): ChainOutput => ({
  reference: { transactionId: "ab".repeat(32), index: 0 },
  address: "addr_test1vqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq9nnp9y",
  lovelace: 2_000_000n,
  // the tokens of the policy the row's transaction holds among its outputs, whichever output holds each
  assets: row.held.map((name) => ({
    policy: release.policy,
    name,
    quantity: 1n,
  })),
});

const foundOf = (row: Row): Found | undefined => {
  const p = row.presented;
  if (p === undefined) return undefined;
  return {
    output: outputOf(row),
    facts: {
      registry: p.registry,
      aid: p.aid,
      s: BigInt(p.s),
      d: p.d,
      ee: BigInt(p.ee),
      k: {
        digests: p.k.digests,
        threshold: plutusDataFromHex(p.k.threshold),
      },
      n: {
        digests: p.n.digests,
        threshold: plutusDataFromHex(p.n.threshold),
      },
      attestedAt: BigInt(p.attestedAt),
      count: BigInt(p.count),
    },
  };
};

const contextOf = (row: Row): Context => ({
  policy: release.policy,
  registry: release.registry,
  checkpoint: row.checkpoint,
});

const verdictOf = (row: Row, maxAge = row.requirement!.maxAge): Verdict =>
  judgeWithin(foundOf(row), contextOf(row), maxAge, row.upper);

const mismatches = (
  judge: (row: Row) => string,
  rows: Row[] = selected,
): string[] => rows.filter((r) => judge(r) !== r.expected).map((r) => r.name);

test("the selection of the release's freshness rows is neither empty nor every row", () => {
  assert.ok(selected.length > 0, "no row of the release is run");
  assert.ok(
    selected.length < release.rows.length,
    "every row of the release is run: the selection excludes nothing",
  );
  // every verdict the judge can give is the recorded verdict of some selected row, so no clause is judged by no row
  for (const verdict of verdicts)
    assert.ok(
      selected.some((r) => r.expected === verdict),
      `no selected row of the release has the verdict ${verdict}`,
    );
});

test("the judgement gives the recorded verdict on each selected row of the release", () => {
  assert.deepEqual(
    mismatches((r) => verdictOf(r)),
    [],
  );
});

test("a row's attestation hashes to a token the row holds exactly when the row is not refused as not minted", () => {
  const withPresented = selected.filter(
    (r) =>
      r.presented !== undefined &&
      r.expected !== "noAttestation" &&
      r.expected !== "notMinted",
  );
  assert.ok(withPresented.length > 0);
  for (const r of withPresented)
    assert.ok(
      r.held.includes(attestationName(foundOf(r)!.facts)),
      `${r.name}: the facts hash to no token the row holds`,
    );
  const notMinted = selected.filter((r) => r.expected === "notMinted");
  assert.ok(notMinted.length > 0);
  for (const r of notMinted)
    assert.ok(
      !r.held.includes(attestationName(foundOf(r)!.facts)),
      `${r.name}: the facts hash to a token the row holds`,
    );
});

test("the check can fail: a judgement that accepts everything, and one that ignores the age, disagree with the release", () => {
  assert.notDeepEqual(
    mismatches(() => "accepted"),
    [],
  );
  assert.notDeepEqual(
    mismatches((r) => verdictOf(r, Number.MAX_SAFE_INTEGER)),
    [],
  );
  assert.notDeepEqual(
    mismatches((r) => verdictOf(r, -1)),
    [],
  );
});

test("a window in minutes is a maximum age of that many times sixty thousand milliseconds, on every selected row", () => {
  for (const minutes of [1, 2, 15, 60])
    for (const r of selected)
      assert.equal(
        judgeAttestation(foundOf(r), contextOf(r), minutes, r.upper),
        judgeWithin(foundOf(r), contextOf(r), minutes * 60_000, r.upper),
        `${r.name} at ${minutes} minutes`,
      );
});

test("the age is counted to the last valid instant, and exactly the window is not too old", () => {
  const accepted = selected.find(
    (r) => r.expected === "accepted" && r.presented !== undefined,
  )!;
  const found = foundOf(accepted)!;
  const edge = Number(found.facts.attestedAt) + 3 * 60_000;
  assert.equal(
    judgeAttestation(found, contextOf(accepted), 3, edge),
    "accepted",
  );
  assert.equal(
    judgeAttestation(found, contextOf(accepted), 3, edge + 1),
    "tooOld",
  );
});
