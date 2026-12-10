#!/usr/bin/env node
//// TOOL: evaluates a confirmed payment of the wallet, and three variants of it, through a Koios provider, and writes the
//// answers. The variants are the refusals the script owes: a signature by another key, two wallet outputs under one
//// signature, and the same payment with the checkpoint's datum marked frozen. The inputs of a confirmed payment are spent, so
//// they are handed to the evaluation as additional outputs; the control is the unchanged payment, which must pass.
//// Used by hand for the acceptance record; no command of `sckw` calls it and no check cites a live answer.

import { writeFileSync } from "node:fs";
import * as C from "@emurgo/cardano-serialization-lib-nodejs";
import { koios } from "../chain/koios.js";
import type { ChainOutput } from "../chain/chain.js";
import { httpTransport, type Transport } from "../chain/transport.js";
import { representativeAsset } from "../checkpoint.js";
import { signedText } from "../layouts/signed-text.js";
import { encodePlutusData } from "../layouts/plutus-data.js";
import { walletFile } from "../settings.js";
import { testSigner } from "../vectors/signer.js";

const [url, paymentId, walletPath, out] = process.argv.slice(2);
if (!url || !paymentId || !walletPath || !out) {
  process.stderr.write(
    "usage: refusals KOIOS-URL PAYMENT-TRANSACTION-ID SCKW.JSON OUT.json\n",
  );
  process.exit(2);
}
const transport: Transport = httpTransport(url);
const ask = async (path: string, body: unknown): Promise<any> =>
  (await transport({ method: "POST", path, body })).body;

const { parameters } = walletFile(walletPath, 0);
const chain = koios(transport);

// the confirmed payment and what it spent
const [{ cbor }] = await ask("/tx_cbor", { _tx_hashes: [paymentId] });
const [info] = await ask("/tx_info", {
  _tx_hashes: [paymentId],
  _inputs: true,
  _metadata: false,
  _assets: false,
  _withdrawals: false,
  _certs: false,
  _scripts: false,
  _bytecode: false,
});
const resolvedInput = (i: any): ChainOutput => ({
  reference: { transactionId: i.tx_hash, index: i.tx_index },
  address: i.payment_addr.bech32,
  lovelace: BigInt(i.value),
  assets: [],
});
const spentInputs: ChainOutput[] = info.inputs.map(resolvedInput);
const asset = representativeAsset(parameters);
const [checkpoint] = await chain.holdersOf(asset.policy, asset.name);
if (!checkpoint?.datum) throw new Error("no checkpoint holder");

const walletInput = spentInputs.find(
  (o) =>
    C.Address.from_bech32(o.address).payment_cred()?.kind() ===
    C.CredKind.Script,
)!;
const frozenDatum = (datum: string): string => {
  const json = JSON.parse(
    C.PlutusData.from_hex(datum).to_json(C.PlutusDatumSchema.DetailedSchema),
  );
  json.fields[0].fields[4] = { constructor: 1, fields: [] };
  return C.PlutusData.from_json(
    JSON.stringify(json),
    C.PlutusDatumSchema.DetailedSchema,
  ).to_hex();
};

const ogmiosOutput = (o: ChainOutput) => ({
  transaction: { id: o.reference.transactionId },
  index: o.reference.index,
  address: o.address,
  value: {
    ada: { lovelace: Number(o.lovelace) },
    ...Object.fromEntries(
      [...new Set(o.assets.map((a) => a.policy))].map((p) => [
        p,
        Object.fromEntries(
          o.assets
            .filter((a) => a.policy === p)
            .map((a) => [a.name, Number(a.quantity)]),
        ),
      ]),
    ),
  },
  ...(o.datum ? { datum: o.datum } : {}),
});

const evaluate = async (transactionHex: string, additional: ChainOutput[]) =>
  ask("/ogmios", {
    jsonrpc: "2.0",
    method: "evaluateTransaction",
    params: {
      transaction: { cbor: transactionHex },
      additionalUtxo: additional.map(ogmiosOutput),
    },
    id: 1,
  });

// the three variants of the confirmed payment
const tx = C.Transaction.from_hex(cbor);
const body = tx.body();
const witnesses = tx.witness_set();
const confirmedRedeemer = witnesses.redeemers()!.get(0);
const fields = confirmedRedeemer.data().as_constr_plutus_data()!.data();
const paymentOutput = body.outputs().get(0);
const change = body.outputs().get(1);
const text = signedText({
  spent: walletInput.reference,
  paymentAddress: paymentOutput.address().to_bech32(),
  paymentLovelace: BigInt(paymentOutput.amount().coin().to_str()),
  changeLovelace: BigInt(change.amount().coin().to_str()),
});

const withBody = (
  inputs: C.TransactionInputs,
  redeemers: C.Redeemers,
): string => {
  const rebuilt = C.TransactionBody.new_tx_body(
    inputs,
    body.outputs(),
    body.fee(),
  );
  for (const [get, set] of [
    [body.collateral(), (v: any) => rebuilt.set_collateral(v)],
    [body.reference_inputs(), (v: any) => rebuilt.set_reference_inputs(v)],
    [body.script_data_hash(), (v: any) => rebuilt.set_script_data_hash(v)],
    [
      body.validity_start_interval_bignum(),
      (v: any) => rebuilt.set_validity_start_interval_bignum(v),
    ],
  ] as const)
    if (get) set(get);
  const set = C.TransactionWitnessSet.from_bytes(witnesses.to_bytes());
  set.set_redeemers(redeemers);
  return C.Transaction.new(rebuilt, set).to_hex();
};
const inputsOf = (): C.TransactionInput[] =>
  Array.from({ length: body.inputs().len() }, (_, i) => body.inputs().get(i));
const key = (i: C.TransactionInput) =>
  `${i.transaction_id().to_hex()}#${i.index().toString().padStart(8, "0")}`;
const positionIn = (list: C.TransactionInput[], o: ChainOutput) =>
  list.findIndex(
    (i) =>
      i.transaction_id().to_hex() === o.reference.transactionId &&
      i.index() === o.reference.index,
  );
const redeemerAt = (position: number, data: C.PlutusData): C.Redeemers => {
  const r = C.Redeemers.new();
  r.add(
    C.Redeemer.new(
      confirmedRedeemer.tag(),
      C.BigNum.from_str(String(position)),
      data,
      confirmedRedeemer.ex_units(),
    ),
  );
  return r;
};

// 1. the signature of another key over the same text
const stranger = testSigner(9);
const strangerList = C.PlutusList.new();
strangerList.add(
  C.PlutusData.from_bytes(encodePlutusData(stranger.sign(text))),
);
for (let i = 1; i < fields.len(); i++) strangerList.add(fields.get(i));
const byStranger = withBody(
  body.inputs(),
  redeemerAt(
    positionIn(inputsOf(), walletInput),
    C.PlutusData.new_constr_plutus_data(
      C.ConstrPlutusData.new(C.BigNum.from_str("0"), strangerList),
    ),
  ),
);

// 2. a second wallet output spent under the same signature (a live output of the wallet: the change of the payment itself)
const [secondWallet] = (await chain.outputsAt(walletInput.address)).filter(
  (o) => o.assets.length === 0,
);
if (!secondWallet)
  throw new Error("the wallet holds no second output to spend");
const second = C.TransactionInput.new(
  C.TransactionHash.from_hex(secondWallet.reference.transactionId),
  secondWallet.reference.index,
);
const both = [...inputsOf(), second].sort((a, b) => (key(a) < key(b) ? -1 : 1));
const bothSet = C.TransactionInputs.new();
for (const i of both) bothSet.add(i);
const redeemers = C.Redeemers.new();
for (const o of [walletInput, secondWallet])
  redeemers.add(
    C.Redeemer.new(
      confirmedRedeemer.tag(),
      C.BigNum.from_str(String(positionIn(both, o))),
      confirmedRedeemer.data(),
      confirmedRedeemer.ex_units(),
    ),
  );
const twoOutputs = withBody(bothSet, redeemers);

const answer = async (
  label: string,
  transactionHex: string,
  additional: ChainOutput[],
) => {
  const result = await evaluate(transactionHex, additional);
  return {
    label,
    answer: result.error ? { error: result.error } : { result: result.result },
  };
};
// The checkpoint is on the ledger, and the provider refuses an additional output that overlaps the ledger. So the checkpoint is
// copied to a reference the ledger does not know, the transaction is made to read the copy, and the copy is evaluated twice:
// as it is (a control: the substitution alone must not refuse) and with its datum marked frozen.
const copyReference = { transactionId: "ff".repeat(32), index: 0 };
const readingTheCopy = (() => {
  const refs = C.TransactionInputs.new();
  refs.add(
    C.TransactionInput.new(
      C.TransactionHash.from_hex(copyReference.transactionId),
      copyReference.index,
    ),
  );
  const rebuilt = C.TransactionBody.new_tx_body(
    body.inputs(),
    body.outputs(),
    body.fee(),
  );
  const collateral = body.collateral();
  if (collateral) rebuilt.set_collateral(collateral);
  rebuilt.set_reference_inputs(refs);
  const dataHash = body.script_data_hash();
  if (dataHash) rebuilt.set_script_data_hash(dataHash);
  const start = body.validity_start_interval_bignum();
  if (start) rebuilt.set_validity_start_interval_bignum(start);
  return C.Transaction.new(rebuilt, witnesses).to_hex();
})();
const copy = { ...checkpoint, reference: copyReference };
const frozenCheckpoint = { ...copy, datum: frozenDatum(checkpoint.datum) };
const record = {
  network: "preprod",
  confirmedPayment: paymentId,
  signedText: Buffer.from(text).toString("utf8"),
  checkpointOutput: `${checkpoint.reference.transactionId}#${checkpoint.reference.index}`,
  evaluations: [
    await answer(
      "the confirmed payment, unchanged: the control, which must pass",
      cbor,
      [...spentInputs, checkpoint],
    ),
    await answer(
      "the same payment signed over the same text by another key",
      byStranger,
      [...spentInputs, checkpoint],
    ),
    await answer(
      "two wallet outputs spent under the one signature",
      twoOutputs,
      [...spentInputs, checkpoint],
    ),
    await answer(
      "the same payment reading a copy of the checkpoint, unchanged: the control of the substitution, which must pass",
      readingTheCopy,
      [...spentInputs, copy],
    ),
    await answer(
      "the same payment reading the copy of the checkpoint with its datum marked frozen",
      readingTheCopy,
      [...spentInputs, frozenCheckpoint],
    ),
  ],
};
writeFileSync(out, JSON.stringify(record, null, 2) + "\n");
for (const e of record.evaluations)
  process.stdout.write(
    `${"error" in e.answer ? "REFUSED" : "ACCEPTED"}  ${e.label}\n`,
  );
