import assert from "node:assert/strict";
import { verify, createPublicKey } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as C from "@emurgo/cardano-serialization-lib-nodejs";
import type { ChainOutput } from "../src/chain/chain.js";
import { attestedAt } from "../src/attestation.js";
import { judgeCheckpoint } from "../src/checkpoint.js";
import { fromHex, hex } from "../src/layouts/bytes.js";
import { encodeKey } from "../src/layouts/cesr.js";
import { encodePlutusData } from "../src/layouts/plutus-data.js";
import { redeemer as redeemerData } from "../src/layouts/redeemer.js";
import { signedText } from "../src/layouts/signed-text.js";
import { formatBalance } from "../src/balance.js";
import { koios } from "../src/chain/koios.js";
import { replayTransport } from "../src/chain/transport.js";
import { pay, type Approver } from "../src/pay.js";
import { Refusal } from "../src/refusal.js";
import {
  buildMerge,
  buildPayment,
  signUnsigned,
  type Facts,
} from "../src/transactions.js";
import { testSigner } from "../src/vectors/signer.js";
import {
  awaitingTermination,
  bornAt,
  frozen,
  keyedBy,
  poisoned,
} from "./support/datum.js";
import {
  fixtureVault,
  independentVaultAddress,
  makeWorld,
  parameters,
  wallet,
  walletAddress,
  checkpointAsset,
  type AttestationOptions,
  type World,
  type WorldChanges,
} from "./support/world.js";

const show = (value: unknown): string =>
  JSON.stringify(value, (_key, v) =>
    typeof v === "bigint" ? v.toString() : v,
  );

const owner = testSigner(7);
const stranger = testSigner(9);
const destination =
  "addr_test1vzswt08580yuq89mf0zkgdy8g23ex25zaxuv0h68e4mmhxgs248vm";

/** The recorded world, with the checkpoint's current key replaced by one the test holds. */
const worldOf = (changes: WorldChanges = {}): Promise<World> =>
  makeWorld({
    ...changes,
    checkpoint: (o) =>
      (changes.checkpoint ?? ((x) => x))(keyedBy(o, owner.publicKey)),
  });

const approverBy = (
  signer: typeof owner,
  shown: Uint8Array[] = [],
): Approver => ({
  approve: async (text) => {
    shown.push(text);
    return signer.sign(text);
  },
});

const walletOutputsOf = (world: World): ChainOutput[] =>
  [...world.outputs.values()]
    .filter((o) => o.address === walletAddress)
    .sort((a, b) => Number(b.lovelace - a.lovelace));

const factsOf = async (
  world: World,
  checkpoint?: ChainOutput,
): Promise<Facts> => {
  const vaultAddress = await independentVaultAddress();
  const asset = checkpointAsset;
  const [holder] = await world.chain.holdersOf(asset.policy, asset.name);
  const [attestation] = await world.chain.holdersOfPolicy(
    parameters.attestationPolicy,
  );
  return {
    wallet: wallet(),
    chain: await world.chain.parameters(),
    tip: await world.chain.tip(),
    vault: {
      address: vaultAddress,
      outputs: await world.chain.outputsAt(vaultAddress),
    },
    checkpoint: checkpoint ?? holder!,
    ...(attestation ? { attestation } : {}),
  };
};

const deps = (world: World, approver: Approver) => ({
  chain: world.chain,
  vault: fixtureVault(),
  wallet: wallet(),
  approver,
  report: () => {},
  pollMilliseconds: 0,
});

const referenceOf = (o: ChainOutput): string =>
  `${o.reference.transactionId}#${o.reference.index}`;

const transactionId = (hexOfTransaction: string): string =>
  C.FixedTransaction.new_from_body_bytes(
    C.Transaction.from_hex(hexOfTransaction).body().to_bytes(),
  )
    .transaction_hash()
    .to_hex();

// ------------------------------------------------------------------ merge before sign

test("with several ADA-only outputs the text to sign names the wallet output of a merge that is already confirmed, never a merged output", async () => {
  const world = await worldOf();
  const before = walletOutputsOf(world);
  assert.ok(
    before.length >= 3,
    "the recording should hold at least three wallet outputs",
  );
  const seen: {
    events: string[];
    unspentWhenAsked: boolean;
    mergedOutputsGone: boolean;
    spend: string;
  }[] = [];
  const approver: Approver = {
    approve: async (text) => {
      const spend = (
        JSON.parse(Buffer.from(text).toString("utf8")) as { spend: string }
      ).spend;
      seen.push({
        events: [...world.events],
        unspentWhenAsked: world.outputs.has(spend),
        mergedOutputsGone: before.every(
          (o) => !world.outputs.has(referenceOf(o)),
        ),
        spend,
      });
      return owner.sign(text);
    },
  };
  const result = await pay(deps(world, approver), {
    to: destination,
    amount: 3_000_000n,
  });

  assert.equal(world.submitted.length, 2, "one merge, then one payment");
  const merge = C.Transaction.from_hex(world.submitted[0]!);
  const mergeId = transactionId(world.submitted[0]!);
  assert.deepEqual(result.merges, [mergeId]);
  assert.equal(result.transactionId, transactionId(world.submitted[1]!));
  // the exact output the merge made at the wallet address, not the vault's change
  const outputs = merge.body().outputs();
  const atWallet = Array.from({ length: outputs.len() }, (_, i) => i).filter(
    (i) => outputs.get(i).address().to_bech32() === walletAddress,
  );
  assert.equal(
    atWallet.length,
    1,
    "a merge makes exactly one output at the wallet address",
  );

  assert.equal(seen.length, 1, "the owner is asked once");
  assert.equal(seen[0]!.spend, `${mergeId}#${atWallet[0]}`);
  assert.deepEqual(
    seen[0]!.events,
    [`submitted:${mergeId}`, `confirmed:${mergeId}`],
    "the owner must be asked after the merge is submitted and then confirmed, and not before",
  );
  assert.ok(
    seen[0]!.unspentWhenAsked,
    "the merge output was not yet an unspent output when the owner was asked",
  );
  assert.ok(
    seen[0]!.mergedOutputsGone,
    "a merged output was still unspent when the owner was asked",
  );
  for (const o of before) assert.notEqual(seen[0]!.spend, referenceOf(o));
});

test("with one ADA-only output nothing is merged and the text names that output", async () => {
  const world = await worldOf({
    walletOutputs: (all) =>
      [...all].sort((a, b) => Number(b.lovelace - a.lovelace)).slice(0, 1),
  });
  const only = walletOutputsOf(world);
  assert.equal(only.length, 1);
  const shown: Uint8Array[] = [];
  const result = await pay(deps(world, approverBy(owner, shown)), {
    to: destination,
    amount: 3_000_000n,
  });
  assert.deepEqual(result.merges, []);
  assert.equal(world.submitted.length, 1);
  const text = JSON.parse(Buffer.from(shown[0]!).toString("utf8")) as {
    spend: string;
  };
  assert.equal(text.spend, referenceOf(only[0]!));
});

test("the text shown is byte for byte the text the layout writes for that spend, payment and change", async () => {
  const world = await worldOf({
    walletOutputs: (all) =>
      [...all].sort((a, b) => Number(b.lovelace - a.lovelace)).slice(0, 1),
  });
  const only = walletOutputsOf(world)[0]!;
  const shown: Uint8Array[] = [];
  await pay(deps(world, approverBy(owner, shown)), {
    to: destination,
    amount: 3_000_000n,
  });
  const expected = signedText({
    spent: only.reference,
    paymentAddress: destination,
    paymentLovelace: 3_000_000n,
    changeLovelace: only.lovelace - 3_000_000n,
  });
  assert.equal(hex(shown[0]!), hex(expected));
});

// ------------------------------------------------------------------ the signature is checked before anything is built

/** The builders, counting how often payment construction is entered and what had happened by the time the owner was asked. */
const watched = () => {
  const entered = { merge: 0, payment: 0 };
  return {
    entered,
    builders: {
      buildMerge: (...args: Parameters<typeof buildMerge>) => {
        entered.merge++;
        return buildMerge(...args);
      },
      buildPayment: (...args: Parameters<typeof buildPayment>) => {
        entered.payment++;
        return buildPayment(...args);
      },
    },
  };
};

test("a signature by another key is refused, naming the checkpoint's key, and payment construction is never entered", async () => {
  const world = await worldOf();
  const { entered, builders } = watched();
  let enteredWhenAsked = -1;
  const approver: Approver = {
    approve: async (text) => {
      enteredWhenAsked = entered.payment;
      return stranger.sign(text);
    },
  };
  await assert.rejects(
    pay(
      { ...deps(world, approver), builders },
      { to: destination, amount: 3_000_000n },
    ),
    (error: Error) => {
      assert.match(error.message, /current key/);
      assert.ok(
        error.message.includes(encodeKey(owner.publicKey).slice(0, 8)),
        error.message,
      );
      assert.ok(
        !error.message.includes(encodeKey(stranger.publicKey)),
        "the full key of the stranger is not known or named",
      );
      return true;
    },
  );
  assert.equal(
    enteredWhenAsked,
    0,
    "the owner was never asked, or payment construction began before",
  );
  assert.equal(
    entered.payment,
    0,
    "payment construction was entered after a signature by another key",
  );
  assert.equal(
    entered.merge,
    2,
    "the merge, which needs no signature, was built to evaluate and again with its budget",
  );
  assert.equal(world.submitted.length, 1, "only the merge went out");
});

test("an answer that is not 64 bytes is refused and payment construction is never entered", async () => {
  const world = await worldOf();
  const { entered, builders } = watched();
  let asked = false;
  const approver: Approver = {
    approve: async () => {
      asked = true;
      return new Uint8Array(63);
    },
  };
  await assert.rejects(
    pay(
      { ...deps(world, approver), builders },
      { to: destination, amount: 3_000_000n },
    ),
    /64 bytes/,
  );
  assert.ok(asked);
  assert.equal(
    entered.payment,
    0,
    "payment construction was entered after a malformed signature",
  );
  assert.equal(world.submitted.length, 1, "only the merge went out");
});

test("a signature by the identity's key does enter payment construction once, so the two refusals above are not vacuous", async () => {
  const world = await worldOf();
  const { entered, builders } = watched();
  await pay(
    { ...deps(world, approverBy(owner)), builders },
    { to: destination, amount: 3_000_000n },
  );
  assert.equal(
    entered.payment,
    2,
    "built once to evaluate, once with the evaluated budget",
  );
});

// ------------------------------------------------------------------ what the program builds passes the real script

const evaluate = async (world: World, hexOfTransaction: string) =>
  world.chain.evaluate(hexOfTransaction);

const spentOf = async (world: World) => {
  const spent = walletOutputsOf(world)[0]!;
  const amount = 3_000_000n;
  const text = signedText({
    spent: spent.reference,
    paymentAddress: destination,
    paymentLovelace: amount,
    changeLovelace: spent.lovelace - amount,
  });
  return { spent, amount, text };
};

test("the merge the program builds is accepted by the compiled script", async () => {
  const world = await worldOf();
  const facts = await factsOf(world);
  const merged = walletOutputsOf(world);
  const merge = buildMerge(facts, merged);
  const evaluation = await evaluate(world, merge.hex);
  assert.deepEqual(evaluation.ok, true, show(evaluation));
});

test("the signed payment the program builds is accepted by the compiled script", async () => {
  const world = await worldOf();
  const facts = await factsOf(world);
  const { spent, amount, text } = await spentOf(world);
  const unsigned = buildPayment(
    facts,
    spent,
    { to: destination, amount },
    owner.sign(text),
  );
  const evaluation = await evaluate(world, unsigned.hex);
  assert.deepEqual(evaluation.ok, true, show(evaluation));
  // the compiled validator ran: what it cost is what the published cost figures say the signed branch costs
  const published = JSON.parse(
    readFileSync(
      new URL("../../../docs/vectors/cost-v1.json", import.meta.url),
      "utf8",
    ),
  ).branches.find(
    (b: { branch: string }) => b.branch === "signed, enterprise destination",
  );
  assert.ok(evaluation.ok);
  const memory = Number(evaluation.budgets[0]!.memory);
  assert.ok(
    memory >= published.script.memory * 0.9 &&
      memory <= published.harness.memory * 1.1,
    `the spend cost ${memory} memory units; the published cost of the branch is ${published.script.memory} to ${published.harness.memory}`,
  );
  // the payment takes only the one wallet output and the vault's own outputs, and reads the checkpoint
  const body = C.Transaction.from_hex(unsigned.hex).body();
  const inputs = Array.from({ length: body.inputs().len() }, (_, i) =>
    body.inputs().get(i),
  );
  const walletInputs = inputs.filter(
    (i) => `${i.transaction_id().to_hex()}#${i.index()}` === referenceOf(spent),
  );
  assert.equal(walletInputs.length, 1);
  assert.equal(body.reference_inputs()?.len(), 2);
  assert.ok(
    body.script_data_hash(),
    "a script transaction carries the hash of its script data",
  );
  assert.ok(
    body.collateral()?.len(),
    "a script transaction carries collateral",
  );
});

test("the fee covers the size of the signed transaction and the cost of the script", async () => {
  const world = await worldOf();
  const shown: Uint8Array[] = [];
  await pay(deps(world, approverBy(owner, shown)), {
    to: destination,
    amount: 3_000_000n,
  });
  const hexOfPayment = world.submitted[1]!;
  const tx = C.Transaction.from_hex(hexOfPayment);
  const params = await world.chain.parameters();
  const last = [...world.evaluated].reverse().find((e) => e.evaluation.ok)!;
  assert.ok(last.evaluation.ok);
  const budget = last.evaluation.budgets[0]!;
  const execution = BigInt(
    Math.ceil(
      params.priceMemory * Number(budget.memory) +
        params.priceSteps * Number(budget.steps),
    ),
  );
  const minimum =
    params.minFeeA * BigInt(tx.to_bytes().length) + params.minFeeB + execution;
  assert.ok(
    BigInt(tx.body().fee().to_str()) >= minimum,
    `fee ${tx.body().fee().to_str()} below ${minimum}`,
  );
});

test("the payment reads the attestation as a reference input, ends its validity inside the attestation's window, and neither spends nor burns it", async () => {
  const world = await worldOf();
  const facts = await factsOf(world);
  const { spent, amount, text } = await spentOf(world);
  const unsigned = buildPayment(
    facts,
    spent,
    { to: destination, amount },
    owner.sign(text),
  );
  const attestation = facts.attestation!;
  const stated = attestedAt(attestation)!;
  const body = C.Transaction.from_hex(unsigned.hex).body();
  const references = Array.from(
    { length: body.reference_inputs()!.len() },
    (_, i) =>
      referenceOf({
        reference: inputRef(body.reference_inputs()!.get(i)),
      } as ChainOutput),
  );
  assert.ok(
    references.includes(referenceOf(attestation)),
    "the attestation is a reference input",
  );
  const inputs = Array.from({ length: body.inputs().len() }, (_, i) =>
    referenceOf({ reference: inputRef(body.inputs().get(i)) } as ChainOutput),
  );
  assert.ok(
    !inputs.includes(referenceOf(attestation)),
    "the attestation is not spent",
  );
  const deadline = stated + parameters.attestationWindowMinutes * 60_000;
  assert.ok(
    Date.parse(unsigned.validUntilTime) <= deadline,
    `valid until ${unsigned.validUntilTime}, past the attestation's deadline ${new Date(deadline).toISOString()}`,
  );
  assert.ok(
    Date.parse(unsigned.validUntilTime) > deadline - 2_000,
    "the validity ends at the deadline, the latest the script allows",
  );
  assert.equal(body.mint(), undefined, "nothing is burnt");
});

test("without the attestation the compiled script refuses the same payment, and with it accepts: the attestation is what the script asks for", async () => {
  const world = await worldOf();
  const facts = await factsOf(world);
  const { spent, amount, text } = await spentOf(world);
  const { attestation: _read, ...without } = facts;
  const build = (f: typeof facts) =>
    buildPayment(f, spent, { to: destination, amount }, owner.sign(text));
  assert.equal((await evaluate(world, build(facts).hex)).ok, true);
  refusedByValidator(await evaluate(world, build(without).hex));
});

// the position of a transaction input, as a reference
const inputRef = (i: C.TransactionInput) => ({
  transactionId: i.transaction_id().to_hex(),
  index: i.index(),
});

const refusedByValidator = (
  evaluation: Awaited<ReturnType<typeof evaluate>>,
): void => {
  assert.equal(
    evaluation.ok,
    false,
    "the script accepted a transaction it must refuse",
  );
  assert.ok(
    !evaluation.ok && /the validator refused/.test(evaluation.reason),
    show(evaluation),
  );
};

test("a payment signed by another key is refused by the validator, and by the signature alone", async () => {
  const world = await worldOf();
  const facts = await factsOf(world);
  const { spent, amount, text } = await spentOf(world);
  const build = (signature: Uint8Array) =>
    buildPayment(facts, spent, { to: destination, amount }, signature);
  const accepted = await evaluate(world, build(owner.sign(text)).hex);
  assert.equal(accepted.ok, true, show(accepted));
  refusedByValidator(await evaluate(world, build(stranger.sign(text)).hex));
});

test("the same payment with a signature over a text that differs in one byte is refused by the validator", async () => {
  const world = await worldOf();
  const facts = await factsOf(world);
  const { spent, amount, text } = await spentOf(world);
  const altered = Uint8Array.from(text);
  altered[altered.length - 3] = altered[altered.length - 3]! ^ 1;
  const build = (signature: Uint8Array) =>
    buildPayment(facts, spent, { to: destination, amount }, signature);
  assert.equal((await evaluate(world, build(owner.sign(text)).hex)).ok, true);
  refusedByValidator(await evaluate(world, build(owner.sign(altered)).hex));
});

/**
 * Two wallet outputs spent in one transaction, each under a signature of its own over its own text, one payment output serving both
 * and each with its own change. Everything the script checks of each spend alone holds; only the count of wallet inputs is wrong.
 */
const withSecondSignedSpend = (
  hexOfTransaction: string,
  first: ChainOutput,
  second: ChainOutput,
  /** The second spend's own signature and change, or none: then it carries the first spend's redeemer and has no change of its own. */
  own: { signature: Uint8Array; amount: bigint } | undefined,
): string => {
  const tx = C.Transaction.from_hex(hexOfTransaction);
  const body = tx.body();
  const refs = Array.from({ length: body.inputs().len() }, (_, i) =>
    body.inputs().get(i),
  );
  refs.push(
    C.TransactionInput.new(
      C.TransactionHash.from_hex(second.reference.transactionId),
      second.reference.index,
    ),
  );
  const name = (i: C.TransactionInput) =>
    `${i.transaction_id().to_hex()}#${i.index().toString().padStart(8, "0")}`;
  refs.sort((a, b) => (name(a) < name(b) ? -1 : 1));
  const inputs = C.TransactionInputs.new();
  for (const r of refs) inputs.add(r);
  const outputs = C.TransactionOutputs.new();
  const old = body.outputs();
  // payment at 0 and the first change at 1 stay where they are; the second change comes next, ahead of the vault's change
  for (let i = 0; i < 2; i++) outputs.add(old.get(i));
  if (own)
    outputs.add(
      C.TransactionOutput.new(
        C.Address.from_bech32(second.address),
        C.Value.new(
          C.BigNum.from_str((second.lovelace - own.amount).toString()),
        ),
      ),
    );
  for (let i = 2; i < old.len(); i++) outputs.add(old.get(i));
  const rebuilt = C.TransactionBody.new_tx_body(inputs, outputs, body.fee());
  const collateral = body.collateral();
  if (collateral) rebuilt.set_collateral(collateral);
  const reference = body.reference_inputs();
  if (reference) rebuilt.set_reference_inputs(reference);
  const dataHash = body.script_data_hash();
  if (dataHash) rebuilt.set_script_data_hash(dataHash);
  const start = body.validity_start_interval_bignum();
  if (start) rebuilt.set_validity_start_interval_bignum(start);
  const ttl = body.ttl_bignum();
  if (ttl) rebuilt.set_ttl(ttl);
  const witnesses = tx.witness_set();
  const firstRedeemer = witnesses.redeemers()!.get(0);
  const redeemers = C.Redeemers.new();
  const secondRedeemer = own
    ? C.PlutusData.from_bytes(
        encodePlutusData(
          redeemerData({
            kind: "signed",
            signature: own.signature,
            paymentIndex: 0,
            changeIndex: 2,
          }),
        ),
      )
    : firstRedeemer.data();
  for (const [o, data] of [
    [first, firstRedeemer.data()],
    [second, secondRedeemer],
  ] as const) {
    const position = refs.findIndex(
      (r) => `${r.transaction_id().to_hex()}#${r.index()}` === referenceOf(o),
    );
    redeemers.add(
      C.Redeemer.new(
        firstRedeemer.tag(),
        C.BigNum.from_str(String(position)),
        data,
        firstRedeemer.ex_units(),
      ),
    );
  }
  witnesses.set_redeemers(redeemers);
  return C.Transaction.new(rebuilt, witnesses).to_hex();
};

test("two wallet outputs each signed for on its own are accepted one at a time and refused together", async () => {
  const world = await worldOf();
  const facts = await factsOf(world);
  const amount = 3_000_000n;
  const [spent, second] = walletOutputsOf(world) as [ChainOutput, ChainOutput];
  const textOf = (o: ChainOutput) =>
    signedText({
      spent: o.reference,
      paymentAddress: destination,
      paymentLovelace: amount,
      changeLovelace: o.lovelace - amount,
    });
  const alone = (o: ChainOutput) =>
    buildPayment(facts, o, { to: destination, amount }, owner.sign(textOf(o)));
  // each spend by itself is accepted: its signature, its payment and its change are all in order
  assert.equal(
    (await evaluate(world, alone(spent).hex)).ok,
    true,
    "the first spend alone",
  );
  assert.equal(
    (await evaluate(world, alone(second).hex)).ok,
    true,
    "the second spend alone",
  );
  // the two together share one payment output and one transaction: only the count of wallet inputs is wrong
  const together = withSecondSignedSpend(alone(spent).hex, spent, second, {
    signature: owner.sign(textOf(second)),
    amount,
  });
  // the rule named is the only one broken: the rebuilt body keeps the finite upper bound and the attestation reference
  const bodyOf = (hex: string) => C.Transaction.from_hex(hex).body();
  assert.equal(
    bodyOf(together).ttl_bignum()?.to_str(),
    bodyOf(alone(spent).hex).ttl_bignum()?.to_str(),
    "the upper bound survives the rebuild",
  );
  assert.equal(
    bodyOf(together).reference_inputs()?.len(),
    bodyOf(alone(spent).hex).reference_inputs()?.len(),
    "the attestation reference survives the rebuild",
  );
  refusedByValidator(await evaluate(world, together));
});

// ------------------------------------------------------------------ the printed state agrees with the script

const states: {
  name: string;
  change: (o: ChainOutput, now: number) => ChainOutput;
  usable: boolean;
}[] = [
  { name: "live and old enough", change: (o) => o, usable: true },
  { name: "frozen", change: (o) => frozen(o), usable: false },
  { name: "poisoned", change: (o) => poisoned(o), usable: false },
  {
    name: "too young",
    change: (o, now) => bornAt(o, now - 1000),
    usable: false,
  },
  {
    name: "awaiting termination",
    change: (o) => awaitingTermination(o),
    usable: false,
  },
];

for (const { name, change, usable } of states) {
  test(`the state of a checkpoint that is ${name} is the verdict the script gives the same datum`, async () => {
    const probe = await makeWorld();
    const now = (await probe.chain.tip()).timeMilliseconds;
    const world = await worldOf({ checkpoint: (o) => change(o, now) });
    const facts = await factsOf(world);
    const { spent, amount, text } = await spentOf(world);
    const unsigned = buildPayment(
      facts,
      spent,
      { to: destination, amount },
      owner.sign(text),
    );
    const verdict = await evaluate(world, unsigned.hex);
    const script = verdict.ok;
    if (!usable) refusedByValidator(verdict);
    const printed = judgeCheckpoint(facts.checkpoint, parameters, now).usable;
    assert.equal(script, usable, "the script's verdict is the expected one");
    assert.equal(
      printed,
      script,
      "the printed state disagrees with the script",
    );
  });
}

test("a payment with no checkpoint among its reference inputs fails the script's evaluation, as the state says", async () => {
  const world = await worldOf();
  const vaultAddress = await independentVaultAddress();
  // an output that is not one the vault spends: the smaller of the vault's two
  const notTheCheckpoint = [...world.outputs.values()]
    .filter((o) => o.address === vaultAddress)
    .sort((a, b) => Number(a.lovelace - b.lovelace))[0]!;
  const facts = await factsOf(world, notTheCheckpoint);
  const { spent, amount, text } = await spentOf(world);
  const unsigned = buildPayment(
    facts,
    spent,
    { to: destination, amount },
    owner.sign(text),
  );
  refusedByValidator(await evaluate(world, unsigned.hex));
  // the control: the same payment with the real checkpoint is accepted
  const control = await factsOf(world);
  assert.equal(
    (
      await evaluate(
        world,
        buildPayment(
          control,
          spent,
          { to: destination, amount },
          owner.sign(text),
        ).hex,
      )
    ).ok,
    true,
  );
  assert.equal(
    judgeCheckpoint(undefined, parameters, facts.tip.timeMilliseconds).usable,
    false,
  );
});

// ------------------------------------------------------------------ refusals before anything is submitted

const refused = async (
  request: { to: string; amount: bigint },
  pattern: RegExp,
) => {
  const world = await worldOf();
  await assert.rejects(pay(deps(world, approverBy(owner)), request), pattern);
  assert.equal(
    world.submitted.length,
    0,
    "something was submitted before the refusal",
  );
};

test("an amount the wallet cannot cover is refused naming the largest amount it can pay, with nothing submitted", async () => {
  const world = await worldOf();
  const total = walletOutputsOf(world).reduce((n, o) => n + o.lovelace, 0n);
  await assert.rejects(
    pay(deps(world, approverBy(owner)), {
      to: destination,
      amount: total + 1n,
    }),
    (error: Error) => {
      assert.ok(error.message.includes(total.toString()), error.message);
      return true;
    },
  );
  assert.equal(world.submitted.length, 0);
});

test("a destination whose stake part is a pointer is refused with a sentence", async () => {
  const pointer = C.PointerAddress.new(
    0,
    C.Credential.from_keyhash(C.Ed25519KeyHash.from_hex("00".repeat(28))),
    C.Pointer.new(1, 2, 3),
  )
    .to_address()
    .to_bech32();
  await refused({ to: pointer, amount: 3_000_000n }, /pointer/);
});

test("a destination of another network is refused with a sentence", async () => {
  const mainnet = C.EnterpriseAddress.new(
    1,
    C.Credential.from_keyhash(C.Ed25519KeyHash.from_hex("00".repeat(28))),
  )
    .to_address()
    .to_bech32();
  await refused({ to: mainnet, amount: 3_000_000n }, /network/);
});

test("a payment below the minimum an output must hold is refused with a sentence", async () => {
  await refused({ to: destination, amount: 1_000n }, /minimum/);
});

test("a payment whose change would be below the minimum an output must hold is refused with a sentence", async () => {
  const world = await worldOf();
  const total = walletOutputsOf(world).reduce((n, o) => n + o.lovelace, 0n);
  await assert.rejects(
    pay(deps(world, approverBy(owner)), {
      to: destination,
      amount: total - 1n,
    }),
    /change|minimum/,
  );
  assert.equal(world.submitted.length, 0);
});

test("the vault's signature is a witness of the transaction body and verifies", async () => {
  const world = await worldOf();
  const facts = await factsOf(world);
  const { spent, amount, text } = await spentOf(world);
  const unsigned = buildPayment(
    facts,
    spent,
    { to: destination, amount },
    owner.sign(text),
  );
  const body = C.Transaction.from_hex(unsigned.hex).body();
  const witness = fixtureVault().witness(fromHex(transactionId(unsigned.hex)));
  const signed = C.Transaction.from_hex(signUnsigned(unsigned, witness));
  assert.equal(signed.body().to_hex(), body.to_hex());
  const vkey = signed.witness_set().vkeys()!.get(0);
  assert.ok(
    verify(
      null,
      fromHex(unsigned.id),
      createPublicKey({
        key: Buffer.concat([
          Buffer.from("302a300506032b6570032100", "hex"),
          vkey.vkey().public_key().as_bytes(),
        ]),
        format: "der",
        type: "spki",
      }),
      vkey.signature().to_bytes(),
    ),
  );
});

test("one approval over one output: a transaction that spends two wallet outputs under that one signature fails in the first spend, whose own text and signature are in order", async () => {
  const world = await worldOf();
  const facts = await factsOf(world);
  const { spent, amount, text } = await spentOf(world);
  const second = walletOutputsOf(world)[1]!;
  const alone = buildPayment(
    facts,
    spent,
    { to: destination, amount },
    owner.sign(text),
  );
  assert.equal(
    (await evaluate(world, alone.hex)).ok,
    true,
    "the control: the one spend alone is accepted",
  );
  const together = withSecondSignedSpend(alone.hex, spent, second, undefined);
  assert.equal(
    C.Transaction.from_hex(together).body().ttl_bignum()?.to_str(),
    C.Transaction.from_hex(alone.hex).body().ttl_bignum()?.to_str(),
    "the upper bound survives the rebuild",
  );
  const verdict = await evaluate(world, together);
  refusedByValidator(verdict);
  // the spend that fails is the first, the one whose text and signature are exactly those the owner approved: the only thing
  // wrong with it is the presence of the second wallet input
  const order = Array.from(
    { length: C.Transaction.from_hex(together).body().inputs().len() },
    (_, i) => {
      const input = C.Transaction.from_hex(together).body().inputs().get(i);
      return `${input.transaction_id().to_hex()}#${input.index()}`;
    },
  );
  assert.ok(
    order.indexOf(referenceOf(spent)) < order.indexOf(referenceOf(second)),
    "the approved output sorts first",
  );
  assert.ok(
    !verdict.ok &&
      verdict.reason.includes(`Spend[${order.indexOf(referenceOf(spent))}]`),
    show(verdict),
  );
});

// ------------------------------------------------------------------ what a stranger can put at the address, and what changes while the owner decides

/** An ADA-only output a stranger sends to the wallet with the hash of a datum nobody else knows: the ledger refuses to spend it. */
const datumHashOutput: ChainOutput = {
  reference: { transactionId: "ab".repeat(32), index: 0 },
  address: walletAddress,
  lovelace: 50_000_000n,
  assets: [],
  datumHash: "cd".repeat(32),
};

test("an output that carries a datum hash is neither merged nor spent, and does not stop a payment from the other outputs", async () => {
  const world = await worldOf({
    walletOutputs: (all) => [...all, datumHashOutput],
  });
  const shown: Uint8Array[] = [];
  const result = await pay(deps(world, approverBy(owner, shown)), {
    to: destination,
    amount: 3_000_000n,
  });
  const merge = C.Transaction.from_hex(world.submitted[0]!).body().inputs();
  const merged = Array.from(
    { length: merge.len() },
    (_, i) =>
      `${merge.get(i).transaction_id().to_hex()}#${merge.get(i).index()}`,
  );
  assert.ok(
    !merged.includes(referenceOf(datumHashOutput)),
    "the output with a datum hash was merged",
  );
  assert.equal(result.merges.length, 1);
  assert.ok(
    world.outputs.has(referenceOf(datumHashOutput)),
    "the output with a datum hash was spent",
  );
  const spend = (
    JSON.parse(Buffer.from(shown[0]!).toString("utf8")) as { spend: string }
  ).spend;
  assert.notEqual(spend, referenceOf(datumHashOutput));
});

test("only the outputs that can be spent count toward what the wallet can pay", async () => {
  const world = await worldOf({
    walletOutputs: (all) => [...all, datumHashOutput],
  });
  const spendable = walletOutputsOf(world)
    .filter((o) => o.datumHash === undefined)
    .reduce((n, o) => n + o.lovelace, 0n);
  await assert.rejects(
    pay(deps(world, approverBy(owner)), {
      to: destination,
      amount: spendable + 1n,
    }),
    (error: Error) => error.message.includes(spendable.toString()),
  );
  assert.equal(world.submitted.length, 0);
});

test("the balance lists an output that carries a datum hash as unspendable", () => {
  const text = formatBalance({
    tip: { slot: 1, timeMilliseconds: 1000 },
    address: walletAddress,
    outputs: [datumHashOutput],
    checkpoint: { usable: true, key: "D" + "A".repeat(43) },
  });
  const line = text
    .split("\n")
    .find((l) => l.includes(referenceOf(datumHashOutput)))!;
  assert.match(line, /unspendable/);
});

test("the provider's answer keeps the hash of a datum the output does not carry", async () => {
  const row = {
    tx_hash: "ab".repeat(32),
    tx_index: 0,
    address: walletAddress,
    value: "50000000",
    asset_list: [],
    datum_hash: "cd".repeat(32),
    inline_datum: null,
    reference_script: null,
  };
  const chain = koios(
    replayTransport({
      version: 1,
      network: "preprod",
      entries: [
        {
          request: {
            method: "POST",
            path: "/address_utxos",
            body: { _addresses: [walletAddress], _extended: true },
          },
          response: {
            status: 200,
            body: [
              row,
              { ...row, tx_index: 1, inline_datum: { bytes: "d87980" } },
            ],
          },
        },
      ],
    }),
  );
  const [bare, inline] = await chain.outputsAt(walletAddress);
  assert.equal(bare!.datumHash, "cd".repeat(32));
  assert.equal(bare!.datum, undefined);
  assert.equal(
    inline!.datumHash,
    undefined,
    "an output with its datum inline needs no witness",
  );
  assert.equal(inline!.datum, "d87980");
});

/** The wallet's outputs as the program sees them once a merge is confirmed, changed by `change`. */
const seenAfterTheMerge = (
  world: World,
  change: (outputs: ChainOutput[]) => ChainOutput[],
): void => {
  const real = world.chain.outputsAt;
  let seenWhileWaiting = false;
  world.chain.outputsAt = async (address) => {
    const outputs = await real(address);
    if (
      address !== walletAddress ||
      !world.events.some((e) => e.startsWith("confirmed:"))
    )
      return outputs;
    // the first look after the confirmation is the program waiting for the merge output to appear, and it appears;
    // what the program reads after that is changed
    if (!seenWhileWaiting) {
      seenWhileWaiting = true;
      return outputs;
    }
    return change(outputs);
  };
};

test("an output that shrank after the merge is refused before the owner is asked, saying what the wallet holds now", async () => {
  const world = await worldOf();
  seenAfterTheMerge(world, (outputs) =>
    outputs.map((o) => ({ ...o, lovelace: 1_500_000n })),
  );
  let asked = 0;
  await assert.rejects(
    pay(deps(world, { approve: async (t) => (asked++, owner.sign(t)) }), {
      to: destination,
      amount: 3_000_000n,
    }),
    (error: Error) => {
      assert.ok(error.message.includes("1500000"), error.message);
      assert.ok(
        error.message.includes(transactionId(world.submitted[0]!)),
        "the merge that already happened is not named",
      );
      return true;
    },
  );
  assert.equal(
    asked,
    0,
    "the owner was asked to approve a payment the wallet cannot cover",
  );
});

test("an output that disappeared after the merge is refused with a sentence, not a crash", async () => {
  const world = await worldOf();
  seenAfterTheMerge(world, () => []);
  let asked = 0;
  await assert.rejects(
    pay(deps(world, { approve: async (t) => (asked++, owner.sign(t)) }), {
      to: destination,
      amount: 3_000_000n,
    }),
    (error: Error) => {
      assert.ok(
        error instanceof Refusal,
        `${error.constructor.name}: ${error.message}`,
      );
      return true;
    },
  );
  assert.equal(asked, 0);
});

test("a refusal after a confirmed merge says that the merge happened, and does not say nothing was sent", async () => {
  for (const approver of [
    { approve: async (t: Uint8Array) => stranger.sign(t) },
    {
      approve: async () => {
        throw new Refusal("the wallet app did not sign within 1 seconds");
      },
    },
  ] as Approver[]) {
    const world = await worldOf();
    await assert.rejects(
      pay(deps(world, approver), { to: destination, amount: 3_000_000n }),
      (error: Error) => {
        assert.ok(
          error.message.includes(transactionId(world.submitted[0]!)),
          error.message,
        );
        assert.match(error.message, /merge/);
        assert.match(error.message, /merge \S+ was confirmed/);
        assert.doesNotMatch(error.message, /nothing was (built or )?sent/);
        return true;
      },
    );
    assert.equal(world.submitted.length, 1, "only the merge went out");
  }
});

// ------------------------------------------------------------------ what a refusal says about what already happened

const idOf = (hexOfTransaction: string): string =>
  transactionId(hexOfTransaction);

/** A world whose provider answers \`confirmations\` as \`counts\` says, by transaction id, and otherwise as the ledger does. */
const withConfirmations = (
  world: World,
  counts: (id: string, asked: number) => number | undefined,
): void => {
  const real = world.chain.confirmations;
  const asked = new Map<string, number>();
  world.chain.confirmations = async (id) => {
    asked.set(id, (asked.get(id) ?? 0) + 1);
    return counts(id, asked.get(id)!) ?? real(id);
  };
};

const quick = { waitLimitMilliseconds: 40, pollMilliseconds: 5 };

test("a payment that is submitted and not seen confirmed is reported as possibly still coming, with its id, and never as unsent", async () => {
  const world = await worldOf();
  let paymentId: string | undefined;
  const submit = world.chain.submit;
  world.chain.submit = async (hex) => {
    if (world.submitted.length === 1) paymentId = idOf(hex);
    return submit(hex);
  };
  withConfirmations(world, (id) => (id === paymentId ? 0 : undefined));
  await assert.rejects(
    pay(
      { ...deps(world, approverBy(owner)), ...quick },
      { to: destination, amount: 3_000_000n },
    ),
    (error: Error) => {
      assert.ok(paymentId, "the payment was never submitted");
      assert.ok(error.message.includes(paymentId), error.message);
      assert.match(error.message, /payment .* was submitted/);
      assert.match(error.message, /may still confirm/);
      assert.ok(
        error.message.includes(idOf(world.submitted[0]!)),
        "the confirmed merge is not named",
      );
      assert.doesNotMatch(
        error.message,
        /not sent|nothing was (built or )?sent|no payment was (built or )?(sent|submitted)/,
      );
      return true;
    },
  );
});

test("a payment whose submission the provider answered with an error is reported as of unknown outcome, with its id and where to look", async () => {
  const world = await worldOf();
  let paymentId: string | undefined;
  const submit = world.chain.submit;
  world.chain.submit = async (hex) => {
    if (world.submitted.length === 1) {
      paymentId = idOf(hex);
      throw new Refusal("the chain provider answered 502 to /submittx");
    }
    return submit(hex);
  };
  await assert.rejects(
    pay(
      { ...deps(world, approverBy(owner)), ...quick },
      { to: destination, amount: 3_000_000n },
    ),
    (error: Error) => {
      assert.ok(paymentId);
      assert.ok(error.message.includes(paymentId), error.message);
      assert.match(error.message, /outcome of the payment \S+ is unknown/);
      assert.doesNotMatch(
        error.message,
        /not sent|nothing was (built or )?sent|no payment was (built or )?(sent|submitted)/,
      );
      return true;
    },
  );
});

test("a merge that is submitted and not seen confirmed is reported as such, and no payment is said to be submitted", async () => {
  const world = await worldOf();
  let mergeId: string | undefined;
  const submit = world.chain.submit;
  world.chain.submit = async (hex) => {
    mergeId ??= idOf(hex);
    return submit(hex);
  };
  withConfirmations(world, (id) => (id === mergeId ? 0 : undefined));
  let asked = 0;
  await assert.rejects(
    pay(
      {
        ...deps(world, { approve: async (t) => (asked++, owner.sign(t)) }),
        ...quick,
      },
      { to: destination, amount: 3_000_000n },
    ),
    (error: Error) => {
      assert.ok(mergeId);
      assert.ok(error.message.includes(mergeId), error.message);
      assert.match(error.message, /not yet known to be confirmed/);
      assert.match(error.message, /no payment was submitted/);
      return true;
    },
  );
  assert.equal(asked, 0);
});

test("a refusal after a merge does not claim the wallet holds the merge output, which may be gone", async () => {
  const world = await worldOf();
  seenAfterTheMerge(world, () => []);
  await assert.rejects(
    pay(deps(world, approverBy(owner)), {
      to: destination,
      amount: 3_000_000n,
    }),
    (error: Error) => {
      assert.doesNotMatch(error.message, /now holds|still holds/);
      assert.match(error.message, /was confirmed/);
      return true;
    },
  );
});

// ------------------------------------------------------------------ the id is known and shown before the provider is asked

const explorer = (id: string): string => `https://explorer.test/tx/${id}`;

test("the id of each transaction is printed before it is handed to the provider", async () => {
  const world = await worldOf();
  const lines: string[] = [];
  const atHandover: string[][] = [];
  const submit = world.chain.submit;
  world.chain.submit = async (hex) => {
    atHandover.push([...lines]);
    return submit(hex);
  };
  await pay(
    {
      ...deps(world, approverBy(owner)),
      report: (l: string) => lines.push(l),
      explorer,
    },
    { to: destination, amount: 3_000_000n },
  );
  assert.equal(world.submitted.length, 2);
  world.submitted.forEach((hex, i) =>
    assert.ok(
      atHandover[i]!.some(
        (l) =>
          l.startsWith("submitting ") &&
          l.includes(idOf(hex)) &&
          l.includes(explorer(idOf(hex))),
      ),
      `transaction ${i} was handed over before its id and its link were printed`,
    ),
  );
});

for (const kind of ["merge", "payment"] as const) {
  test(`a transport failure after the ${kind} was handed over ends with its id, that the outcome is unknown, and where to look`, async () => {
    const world = await worldOf();
    let failed: string | undefined;
    const submit = world.chain.submit;
    world.chain.submit = async (hex) => {
      const first = world.submitted.length === 0;
      if ((kind === "merge") === first) {
        failed = idOf(hex);
        throw new Error("fetch failed: socket hang up");
      }
      return submit(hex);
    };
    await assert.rejects(
      pay(
        { ...deps(world, approverBy(owner)), explorer },
        { to: destination, amount: 3_000_000n },
      ),
      (error: Error) => {
        assert.ok(
          error instanceof Refusal,
          `${error.constructor.name}: ${error.message}`,
        );
        assert.ok(failed);
        assert.ok(
          error.message.includes(`outcome of the ${kind} ${failed} is unknown`),
          error.message,
        );
        assert.ok(error.message.includes(explorer(failed)), error.message);
        assert.match(error.message, /approve again only after that time/);
        assert.doesNotMatch(
          error.message,
          /not sent|nothing was (built or )?sent|no payment was (built or )?sent/,
        );
        return true;
      },
    );
  });

  test(`a reply to the ${kind} that names another transaction ends with the built id, that the outcome is unknown, and where to look`, async () => {
    const world = await worldOf();
    let built: string | undefined;
    const submit = world.chain.submit;
    world.chain.submit = async (hex) => {
      const first = world.submitted.length === 0;
      if ((kind === "merge") === first) {
        built = idOf(hex);
        await submit(hex);
        return "ee".repeat(32);
      }
      return submit(hex);
    };
    await assert.rejects(
      pay(
        { ...deps(world, approverBy(owner)), explorer },
        { to: destination, amount: 3_000_000n },
      ),
      (error: Error) => {
        assert.ok(built);
        assert.ok(
          error.message.includes(`outcome of the ${kind} ${built} is unknown`),
          error.message,
        );
        assert.ok(error.message.includes(explorer(built)), error.message);
        assert.doesNotMatch(error.message, /was submitted and/);
        return true;
      },
    );
  });
}

// ------------------------------------------------------------------ the time after which a transaction can no longer land

test("the validity bound printed beside each id is the bound of the transaction handed over, in slots and in time", async () => {
  const world = await worldOf();
  const tip = await world.chain.tip();
  const lines: string[] = [];
  await pay(
    {
      ...deps(world, approverBy(owner)),
      report: (l: string) => lines.push(l),
      explorer,
    },
    { to: destination, amount: 3_000_000n },
  );
  assert.equal(world.submitted.length, 2);
  world.submitted.forEach((hex, i) => {
    const slot = Number(
      C.Transaction.from_hex(hex).body().ttl_bignum()!.to_str(),
    );
    assert.ok(
      slot > tip.slot && slot <= tip.slot + 1200,
      `transaction ${i} is valid until slot ${slot}, tip ${tip.slot}`,
    );
    const time = new Date(tip.timeMilliseconds + (slot - tip.slot) * 1000)
      .toISOString()
      .replace(".000", "");
    const line = lines.find(
      (l) => l.startsWith("submitting ") && l.includes(idOf(hex)),
    )!;
    assert.ok(line.includes(`valid until slot ${slot}`), line);
    assert.ok(line.includes(time), `${line} does not name ${time}`);
  });
});

test("a refusal about a transaction of unknown outcome says after what time it can no longer land", async () => {
  const world = await worldOf();
  const tip = await world.chain.tip();
  let ttl: number | undefined;
  const submit = world.chain.submit;
  world.chain.submit = async (hex) => {
    if (world.submitted.length === 1) {
      ttl = Number(C.Transaction.from_hex(hex).body().ttl_bignum()!.to_str());
      throw new Error("fetch failed");
    }
    return submit(hex);
  };
  await assert.rejects(
    pay(
      { ...deps(world, approverBy(owner)), explorer },
      { to: destination, amount: 3_000_000n },
    ),
    (error: Error) => {
      assert.ok(ttl);
      const time = new Date(tip.timeMilliseconds + (ttl - tip.slot) * 1000)
        .toISOString()
        .replace(".000", "");
      assert.ok(error.message.includes(`slot ${ttl}`), error.message);
      assert.ok(error.message.includes(time), error.message);
      assert.match(error.message, /only after that time/);
      return true;
    },
  );
});

// ------------------------------------------------------------------ the attestation: found, judged, and refused before the signature

const minute = 60_000;
const window = parameters.attestationWindowMinutes;
const mint = /ckeri attestation mint/;

/** The world with the attestations a test lists, made of the checkpoint the world serves, relative to the chain tip. */
const attested = (
  list: (c: {
    checkpoint: ChainOutput;
    tip: number;
    attest: (
      of: ChainOutput,
      statedMilliseconds: number,
      options?: AttestationOptions,
    ) => ChainOutput;
  }) => ChainOutput[],
): Promise<World> =>
  worldOf({
    attestations: (c) =>
      list({
        checkpoint: c.checkpoint,
        tip: c.tip.timeMilliseconds,
        attest: c.attest,
      }),
  });

/** A payment is refused before the owner is asked and before anything is submitted, saying why. */
const refusedBeforeSignature = async (
  world: World,
  ...patterns: RegExp[]
): Promise<string> => {
  const { entered, builders } = watched();
  const shown: Uint8Array[] = [];
  let message = "";
  await assert.rejects(
    pay(
      { ...deps(world, approverBy(owner, shown)), builders },
      { to: destination, amount: 3_000_000n },
    ),
    (error: Error) => {
      assert.ok(error instanceof Refusal, error.message);
      message = error.message;
      return true;
    },
  );
  assert.equal(shown.length, 0, "the owner was asked to sign");
  assert.equal(world.submitted.length, 0, "something was submitted");
  assert.deepEqual(entered, { merge: 0, payment: 0 }, "a build was entered");
  for (const pattern of patterns) assert.match(message, pattern);
  return message;
};

test("with no attestation at all the payment is refused before the owner is asked, naming the command that mints one", async () => {
  const world = await attested(() => []);
  const message = await refusedBeforeSignature(world, /no attestation/i, mint);
  assert.ok(!message.includes("\n") || message.split("\n").length >= 1);
});

test("attestations of another identifier or another registry are no attestation for this wallet", async () => {
  const world = await attested(({ checkpoint, tip, attest }) => [
    attest(checkpoint, tip - minute, {
      index: 1,
      identifier: new TextEncoder().encode(
        "EAnotherIdentifierXXXXXXXXXXXXXXXXXXXXXXXXX",
      ),
    }),
    attest(checkpoint, tip - minute, { index: 2, registry: "b8".repeat(32) }),
  ]);
  await refusedBeforeSignature(world, /no attestation/i, mint);
});

test("an attestation of the state before an advance is refused as another state, before the owner is asked", async () => {
  const world = await attested(({ checkpoint, tip, attest }) => [
    attest(keyedBy(checkpoint, stranger.publicKey), tip - minute),
  ]);
  await refusedBeforeSignature(world, /another state/i);
});

test("an attestation older than the window is refused naming its age and the window, and the minting command", async () => {
  const world = await attested(({ checkpoint, tip, attest }) => [
    attest(checkpoint, tip - (window + 3) * minute),
  ]);
  await refusedBeforeSignature(
    world,
    new RegExp(`${window + 3} minutes old`),
    new RegExp(`window is ${window} minutes`),
    mint,
  );
});

test("each reason is on its own line when attestations are refused for different reasons", async () => {
  const world = await attested(({ checkpoint, tip, attest }) => [
    attest(checkpoint, tip - (window + 3) * minute, { index: 1 }),
    attest(keyedBy(checkpoint, stranger.publicKey), tip - minute, { index: 2 }),
  ]);
  const message = await refusedBeforeSignature(world);
  const lines = message.split("\n");
  assert.ok(
    lines.some((l) => /another state/i.test(l)),
    message,
  );
  assert.ok(
    lines.some((l) => /minutes old/.test(l)),
    message,
  );
  assert.ok(lines.length >= 2, message);
});

const attestationsAmong = (hex: string, world: World): string[] => {
  const held = new Set(
    [...world.outputs.values()]
      .filter((o) =>
        o.assets.some((a) => a.policy === parameters.attestationPolicy),
      )
      .map(referenceOf),
  );
  const body = C.Transaction.from_hex(hex).body();
  const refs = body.reference_inputs();
  return Array.from({ length: refs?.len() ?? 0 }, (_, i) =>
    referenceOf({ reference: inputRef(refs!.get(i)) } as ChainOutput),
  ).filter((r) => held.has(r));
};

test("among stale attestations, attestations of other states and of other identifiers, the payment reads the freshest one the script accepts, and only that one", async () => {
  let fresh: ChainOutput | undefined;
  let older: ChainOutput | undefined;
  const world = await attested(({ checkpoint, tip, attest }) => {
    fresh = attest(checkpoint, tip - 2 * minute, { index: 5 });
    older = attest(checkpoint, tip - 6 * minute, { index: 4 });
    return [
      attest(checkpoint, tip - (window + 3) * minute, { index: 1 }),
      attest(keyedBy(checkpoint, stranger.publicKey), tip - minute, {
        index: 2,
      }),
      attest(checkpoint, tip - minute, {
        index: 3,
        identifier: new TextEncoder().encode(
          "EAnotherIdentifierXXXXXXXXXXXXXXXXXXXXXXXXX",
        ),
      }),
      older,
      fresh,
    ];
  });
  const result = await pay(deps(world, approverBy(owner)), {
    to: destination,
    amount: 3_000_000n,
  });
  const payment = world.submitted.find(
    (h) => transactionId(h) === result.transactionId,
  )!;
  assert.deepEqual(attestationsAmong(payment, world), [referenceOf(fresh!)]);
  const body = C.Transaction.from_hex(payment).body();
  assert.equal(body.mint(), undefined, "nothing is burnt");
  const spends = Array.from({ length: body.inputs().len() }, (_, i) =>
    referenceOf({ reference: inputRef(body.inputs().get(i)) } as ChainOutput),
  );
  assert.ok(
    !spends.includes(referenceOf(fresh!)),
    "the attestation is not spent",
  );
  assert.ok(!spends.includes(referenceOf(older!)));
  // the payment was evaluated by the compiled script before it was handed over, and accepted
  assert.ok(
    world.evaluated.some(
      (e) => e.evaluation.ok && attestationsAmong(e.hex, world).length === 1,
    ),
    "the script accepted a payment that reads the one attestation",
  );
});

test("an attestation that ages out or is replaced while the owner is signing is refused before the payment is built", async () => {
  const world = await attested(({ checkpoint, tip, attest }) => [
    attest(checkpoint, tip - minute, { index: 1 }),
  ]);
  const { entered, builders } = watched();
  const approver: Approver = {
    approve: async (text) => {
      // the attestation is gone by the time the signature has come back
      for (const [key, o] of [...world.outputs])
        if (o.assets.some((a) => a.policy === parameters.attestationPolicy))
          world.outputs.delete(key);
      return owner.sign(text);
    },
  };
  await assert.rejects(
    pay(
      { ...deps(world, approver), builders },
      { to: destination, amount: 3_000_000n },
    ),
    (error: Error) => {
      assert.match(error.message, /no attestation/i);
      assert.match(error.message, mint);
      return true;
    },
  );
  assert.equal(
    entered.payment,
    0,
    "the payment was built without an attestation",
  );
});

// ------------------------------------------------------------------ the upper bound is the last instant the script accepts

/** The transaction with its upper bound moved by a number of slots. */
const withTtlMoved = (hex: string, slots: number): string => {
  const tx = C.Transaction.from_hex(hex);
  const body = C.TransactionBody.from_bytes(tx.body().to_bytes());
  body.set_ttl(
    C.BigNum.from_str(String(Number(body.ttl_bignum()!.to_str()) + slots)),
  );
  return C.Transaction.new(body, tx.witness_set()).to_hex();
};

test("the upper bound is the latest slot whose last valid instant is inside the window: the script accepts it, and refuses one slot more", async () => {
  // the window ends exactly five slots after the tip, which is a boundary of the ledger's exclusive upper bound
  const world = await attested(({ checkpoint, tip, attest }) => [
    attest(checkpoint, tip - window * minute + 5_000),
  ]);
  const tip = await world.chain.tip();
  const facts = await factsOf(world);
  const { spent, amount, text } = await spentOf(world);
  const payment = buildPayment(
    facts,
    spent,
    { to: destination, amount },
    owner.sign(text),
  ).hex;
  const ttl = Number(
    C.Transaction.from_hex(payment).body().ttl_bignum()!.to_str(),
  );
  assert.equal(
    ttl,
    tip.slot + 5,
    "the upper bound is the slot the window ends at",
  );
  const accepted = await evaluate(world, payment);
  assert.equal(accepted.ok, true, show(accepted));
  refusedByValidator(await evaluate(world, withTtlMoved(payment, 1)));
  assert.equal((await evaluate(world, withTtlMoved(payment, -1))).ok, true);
});

test("a merge reads no attestation and needs none", async () => {
  const none = await attested(() => []);
  const merged = buildMerge(await factsOf(none), walletOutputsOf(none));
  const evaluation = await evaluate(none, merged.hex);
  assert.equal(evaluation.ok, true, show(evaluation));
  const body = C.Transaction.from_hex(merged.hex).body();
  assert.equal(body.reference_inputs()?.len() ?? 0, 0, "a merge reads nothing");
  // even where the world holds an attestation, the merge neither reads, spends nor burns it
  const world = await worldOf();
  const facts = await factsOf(world);
  assert.ok(facts.attestation, "the world holds an attestation");
  const withIt = C.Transaction.from_hex(
    buildMerge(facts, walletOutputsOf(world)).hex,
  ).body();
  assert.equal(withIt.reference_inputs()?.len() ?? 0, 0);
  assert.equal(withIt.mint(), undefined);
});

test("a wallet with several outputs and no attestation is refused before the merge, so nothing is submitted for a payment that cannot be made", async () => {
  const world = await attested(() => []);
  assert.ok(
    walletOutputsOf(world).length > 1,
    "the wallet needs a merge to pay",
  );
  await refusedBeforeSignature(world, /no attestation/i);
});

test("an attestation that goes out of its window while the merge confirms is refused before the owner is asked", async () => {
  // valid for five more seconds at the start; the merge takes the chain past that
  const world = await attested(({ checkpoint, tip, attest }) => [
    attest(checkpoint, tip - window * minute + 5_000),
  ]);
  const start = await world.chain.tip();
  assert.ok(walletOutputsOf(world).length > 1, "the wallet needs a merge");
  let later = 0;
  const realTip = world.chain.tip;
  world.chain.tip = async () => ({
    slot: start.slot + later,
    timeMilliseconds: start.timeMilliseconds + later * 1000,
  });
  void realTip;
  const realSubmit = world.chain.submit;
  world.chain.submit = async (hex) => {
    later = 30;
    return realSubmit(hex);
  };
  const { entered, builders } = watched();
  const shown: Uint8Array[] = [];
  await assert.rejects(
    pay(
      { ...deps(world, approverBy(owner, shown)), builders },
      { to: destination, amount: 3_000_000n },
    ),
    (error: Error) => {
      assert.ok(error instanceof Refusal, error.message);
      assert.match(error.message, /minutes old|no attestation/i);
      assert.match(error.message, mint);
      return true;
    },
  );
  assert.equal(shown.length, 0, "the owner was asked to sign");
  assert.equal(entered.payment, 0, "the payment was built");
  assert.ok(entered.merge > 0, "the merge happened, so the control is real");
});
