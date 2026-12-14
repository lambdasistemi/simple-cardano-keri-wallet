import * as C from "@emurgo/cardano-serialization-lib-nodejs";
import { blake2b } from "@noble/hashes/blake2b";
import type { ChainOutput, ChainParameters, Tip } from "./chain/chain.js";
import { attestedAt } from "./attestation.js";
import { fromHex, hex } from "./layouts/bytes.js";
import { encodePlutusData } from "./layouts/plutus-data.js";
import { redeemer as redeemerData } from "./layouts/redeemer.js";
import {
  parametersData,
  type StakePart,
  type WalletParameters,
} from "./layouts/wallet-address.js";
import { applyData } from "./layouts/uplc.js";

/** What the program knows of the wallet it spends from. */
export type WalletContext = {
  parameters: WalletParameters;
  stake?: StakePart;
  /** The compiled code of the script, from the blueprint, before the parameters are applied. */
  compiledCode: string;
  address: string;
};

/** Every fact a transaction is built from: nothing else is read while building. */
export type Facts = {
  wallet: WalletContext;
  chain: ChainParameters;
  tip: Tip;
  /** The vault's address and its key-locked outputs, which pay the fee and stand as collateral. */
  vault: { address: string; outputs: ChainOutput[] };
  /** The output that holds the representative asset, spent by nobody and read as a reference input. */
  checkpoint: ChainOutput;
  /** The output that carries an attestation of the checkpoint's state, read as a reference input: no spend needs to spend or burn it. */
  attestation?: ChainOutput;
};

/** A transaction before the vault signs it. */
export type Unsigned = {
  hex: string;
  id: string;
  /** The position of the output that goes to the destination, and of the change to the wallet when there is one. */
  paymentIndex?: number;
  changeIndex?: number;
  fee: bigint;
  /** The slot after which the transaction can no longer be included, and the time that slot is. */
  validUntilSlot: number;
  validUntilTime: string;
};

/**
 * How long a transaction can still be included once it is built, in slots (one second each). Short, because it is the time a person
 * must wait before it is safe to approve again after a reply was lost: a transaction cannot land after this bound.
 */
export const validityWindowSlots = 1200;

/** The execution budget the script is given while building; evaluation tells the real one. */
export type Budget = { memory: bigint; steps: bigint };

/** What a script is allowed to cost, until evaluation says what it does cost: the ceiling the cost check holds the script to. */
const placeholderBudget: Budget = { memory: 8_750_000n, steps: 5_000_000_000n };

/** A vault output that can pay a fee: nothing but ADA, and no datum or script. */
export const isPlainAda = (o: ChainOutput): boolean =>
  o.assets.length === 0 &&
  o.datum === undefined &&
  o.datumHash === undefined &&
  o.referenceScript === undefined;

/**
 * A wallet output the program merges or spends: ADA only, and not locked behind a datum only its sender knows. An output with a
 * datum hash needs that datum in the witnesses, which nobody can supply but its sender, so it is never selected.
 */
export const isSpendableAda = (o: ChainOutput): boolean =>
  o.assets.length === 0 && o.datumHash === undefined;

const big = (n: bigint | number): C.BigNum => C.BigNum.from_str(n.toString());

const fraction = (price: number): C.UnitInterval => {
  const [whole = "0", decimals = ""] = price
    .toFixed(12)
    .replace(/0+$/, "")
    .split(".");
  const denominator = 10n ** BigInt(decimals.length);
  return C.UnitInterval.new(big(BigInt(whole + decimals)), big(denominator));
};

const valueOf = (o: {
  lovelace: bigint;
  assets: ChainOutput["assets"];
}): C.Value => {
  const value = C.Value.new(big(o.lovelace));
  if (o.assets.length > 0) {
    const multi = C.MultiAsset.new();
    for (const a of o.assets) {
      const policy = C.ScriptHash.from_hex(a.policy);
      const assets = multi.get(policy) ?? C.Assets.new();
      assets.insert(C.AssetName.new(fromHex(a.name)), big(a.quantity));
      multi.insert(policy, assets);
    }
    value.set_multiasset(multi);
  }
  return value;
};

const inputOf = (o: ChainOutput): C.TransactionInput =>
  C.TransactionInput.new(
    C.TransactionHash.from_hex(o.reference.transactionId),
    o.reference.index,
  );

/** The smallest ADA an output of this address and value must hold under the parameters. */
export const minimumLovelace = (
  chain: ChainParameters,
  output: { address: string; assets: ChainOutput["assets"] },
): bigint => {
  const probe = C.TransactionOutput.new(
    C.Address.from_bech32(output.address),
    valueOf({ lovelace: 1_000_000_000n, assets: output.assets }),
  );
  return BigInt(
    C.min_ada_for_output(
      probe,
      C.DataCost.new_coins_per_byte(big(chain.coinsPerUtxoByte)),
    ).to_str(),
  );
};

const costModels = (chain: ChainParameters): C.Costmdls => {
  const model = C.CostModel.new();
  chain.plutusV3CostModel.forEach((cost, at) =>
    model.set(at, C.Int.from_str(String(cost))),
  );
  const all = C.Costmdls.new();
  all.insert(C.Language.new_plutus_v3(), model);
  return all;
};

const builderFor = (facts: Facts): C.TransactionBuilder => {
  const p = facts.chain;
  const config = C.TransactionBuilderConfigBuilder.new()
    .fee_algo(C.LinearFee.new(big(p.minFeeA), big(p.minFeeB)))
    .pool_deposit(big(500_000_000n))
    .key_deposit(big(2_000_000n))
    .max_value_size(p.maxValueSize)
    .max_tx_size(p.maxTransactionSize)
    .coins_per_utxo_byte(big(p.coinsPerUtxoByte))
    .ex_unit_prices(
      C.ExUnitPrices.new(fraction(p.priceMemory), fraction(p.priceSteps)),
    )
    .ref_script_coins_per_byte(fraction(p.refScriptFeePerByte))
    .build();
  return C.TransactionBuilder.new(config);
};

/** The script with the wallet's parameters applied, which must be the script the wallet address commits to. */
const appliedScript = (wallet: WalletContext): C.PlutusScript => {
  const bytes = applyData(
    fromHex(wallet.compiledCode),
    encodePlutusData(parametersData(wallet.parameters)),
  );
  const script = C.PlutusScript.new_v3(bytes);
  const credential = C.Address.from_bech32(wallet.address)
    .payment_cred()
    ?.to_scripthash()
    ?.to_hex();
  if (hex(blake2b(Uint8Array.of(3, ...bytes), { dkLen: 28 })) !== credential)
    throw new Error(
      "the script built from the blueprint is not the script of the wallet address",
    );
  return script;
};

const dataOf = (data: ReturnType<typeof redeemerData>): C.PlutusData =>
  C.PlutusData.from_bytes(encodePlutusData(data));

const spendWitness = (
  script: C.PlutusScript,
  data: ReturnType<typeof redeemerData>,
  budget: Budget,
): C.PlutusWitness =>
  C.PlutusWitness.new_without_datum(
    script,
    C.Redeemer.new(
      C.RedeemerTag.new_spend(),
      big(0),
      dataOf(data),
      C.ExUnits.new(big(budget.memory), big(budget.steps)),
    ),
  );

/** Pay the fee and stand as collateral from the vault's own plain ADA outputs; the rest goes back to the vault. */
const fundFromVault = (builder: C.TransactionBuilder, facts: Facts): void => {
  const address = C.Address.from_bech32(facts.vault.address);
  const plain = facts.vault.outputs
    .filter(isPlainAda)
    .sort((a, b) => Number(b.lovelace - a.lovelace));
  const largest = plain[0];
  if (largest === undefined)
    throw new Error(
      "the vault holds no plain ADA output to pay the fee and stand as collateral",
    );
  const collateral = C.TxInputsBuilder.new();
  collateral.add_regular_input(address, inputOf(largest), valueOf(largest));
  builder.set_collateral(collateral);
  let paying = 0n;
  for (const o of plain) {
    builder.add_regular_input(address, inputOf(o), valueOf(o));
    paying += o.lovelace;
    if (paying >= 5_000_000n) break;
  }
};

/**
 * The last slot a transaction can be included at: the validity window, and when an attestation is read, no later than the instant
 * it stays good for (the instant it states plus the wallet's window in minutes).
 */
const lastSlot = (facts: Facts, readsAttestation: boolean): number => {
  const window = facts.tip.slot + validityWindowSlots;
  const stated =
    facts.attestation === undefined || !readsAttestation
      ? undefined
      : attestedAt(facts.attestation);
  if (stated === undefined) return window;
  const deadline =
    stated + facts.wallet.parameters.attestationWindowMinutes * 60_000;
  return Math.min(
    window,
    facts.tip.slot + Math.floor((deadline - facts.tip.timeMilliseconds) / 1000),
  );
};

const finish = (
  builder: C.TransactionBuilder,
  facts: Facts,
  readsAttestation = false,
): C.Transaction => {
  builder.set_validity_start_interval_bignum(big(facts.tip.slot));
  builder.set_ttl_bignum(big(lastSlot(facts, readsAttestation)));
  builder.calc_script_data_hash(costModels(facts.chain));
  builder.add_change_if_needed(C.Address.from_bech32(facts.vault.address));
  return builder.build_tx();
};

const unsignedOf = (
  tx: C.Transaction,
  facts: Facts,
  extra: Pick<Unsigned, "paymentIndex" | "changeIndex">,
): Unsigned => {
  const validUntilSlot = Number(tx.body().ttl_bignum()!.to_str());
  return {
    hex: tx.to_hex(),
    id: C.FixedTransaction.new_from_body_bytes(tx.body().to_bytes())
      .transaction_hash()
      .to_hex(),
    fee: BigInt(tx.body().fee().to_str()),
    validUntilSlot,
    validUntilTime: new Date(
      facts.tip.timeMilliseconds + (validUntilSlot - facts.tip.slot) * 1000,
    )
      .toISOString()
      .replace(".000", ""),
    ...extra,
  };
};

/** Fold ADA-only outputs of the wallet into one, with no signature: the script accepts any merge that loses nothing. */
export const buildMerge = (
  facts: Facts,
  merged: ChainOutput[],
  budget: Budget = placeholderBudget,
): Unsigned => {
  const builder = builderFor(facts);
  const script = appliedScript(facts.wallet);
  const wallet = C.Address.from_bech32(facts.wallet.address);
  const inputs = C.TxInputsBuilder.new();
  for (const o of merged)
    inputs.add_plutus_script_input(
      spendWitness(script, redeemerData({ kind: "merge" }), budget),
      inputOf(o),
      valueOf(o),
    );
  builder.set_inputs(inputs);
  const total = merged.reduce((n, o) => n + o.lovelace, 0n);
  builder.add_output(C.TransactionOutput.new(wallet, C.Value.new(big(total))));
  fundFromVault(builder, facts);
  return unsignedOf(finish(builder, facts), facts, {});
};

/** A signed spend: one wallet output, the payment, the change back to the wallet, the checkpoint read as a reference input. */
export const buildPayment = (
  facts: Facts,
  spent: ChainOutput,
  payment: { to: string; amount: bigint },
  signature: Uint8Array,
  budget: Budget = placeholderBudget,
): Unsigned => {
  const builder = builderFor(facts);
  const script = appliedScript(facts.wallet);
  const rest = spent.lovelace - payment.amount;
  const change = rest > 0n || spent.assets.length > 0;
  const form = redeemerData({
    kind: "signed",
    signature,
    paymentIndex: 0,
    ...(change ? { changeIndex: 1 } : {}),
  });
  const inputs = C.TxInputsBuilder.new();
  inputs.add_plutus_script_input(
    spendWitness(script, form, budget),
    inputOf(spent),
    valueOf(spent),
  );
  builder.set_inputs(inputs);
  builder.add_output(
    C.TransactionOutput.new(
      C.Address.from_bech32(payment.to),
      C.Value.new(big(payment.amount)),
    ),
  );
  if (change)
    builder.add_output(
      C.TransactionOutput.new(
        C.Address.from_bech32(spent.address),
        valueOf({ lovelace: rest, assets: spent.assets }),
      ),
    );
  builder.add_reference_input(inputOf(facts.checkpoint));
  if (facts.attestation !== undefined)
    builder.add_reference_input(inputOf(facts.attestation));
  fundFromVault(builder, facts);
  return unsignedOf(finish(builder, facts, true), facts, {
    paymentIndex: 0,
    ...(change ? { changeIndex: 1 } : {}),
  });
};

/** The same transaction with the vault's witness added, ready to submit. */
export const signUnsigned = (
  unsigned: Unsigned,
  witness: { publicKey: Uint8Array; signature: Uint8Array },
): string => {
  const tx = C.Transaction.from_hex(unsigned.hex);
  const set = tx.witness_set();
  const vkeys = C.Vkeywitnesses.new();
  vkeys.add(
    C.Vkeywitness.new(
      C.Vkey.new(C.PublicKey.from_bytes(witness.publicKey)),
      C.Ed25519Signature.from_bytes(witness.signature),
    ),
  );
  set.set_vkeys(vkeys);
  return C.Transaction.new(tx.body(), set, tx.auxiliary_data()).to_hex();
};
