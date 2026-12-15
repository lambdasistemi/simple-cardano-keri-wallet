import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as C from "@emurgo/cardano-serialization-lib-nodejs";
import type {
  Budget,
  Chain,
  ChainOutput,
  Evaluation,
} from "../../src/chain/chain.js";
import { koios } from "../../src/chain/koios.js";
import { replayTransport, type Recording } from "../../src/chain/transport.js";
import { blake2b } from "@noble/hashes/blake2b";
import { registryName, representativeAsset } from "../../src/checkpoint.js";
import { fromHex, hex, utf8 } from "../../src/layouts/bytes.js";
import {
  constr,
  encodePlutusData,
  type PlutusData,
} from "../../src/layouts/plutus-data.js";
import type { WalletParameters } from "../../src/layouts/wallet-address.js";
import { Decrypter } from "age-encryption";
import { openVault, type Vault } from "../../src/vault.js";
import type { WalletContext } from "../../src/transactions.js";

const root = new URL("../../../../", import.meta.url);
const read = (path: string): string =>
  readFileSync(new URL(path, root), "utf8");

const addressVector = JSON.parse(
  read("docs/vectors/wallet-address-v1.json"),
).vectors.find((v: { id: string }) => v.id === "preprod-without-stake-part");

export const parameters: WalletParameters = addressVector.parameters;
export const walletAddress: string = addressVector.address;

/** The policy and name of the asset the wallet's checkpoint holds, under the naming of the pinned release. */
export const checkpointAsset = representativeAsset(parameters);

// The recorded session is of the wallet of the previous parameter layout and of the registry of the previous release,
// whose name did not include the application policy. Its answers are replayed for the wallet the parameters of the
// vectors fix: the wallet address (and its script hash) and the checkpoint's asset name are the ones the layout and the
// pinned naming derive. Everything else in the recording, the datum, the outputs and their values, is the recorded one.
const recordedWalletAddress =
  "addr_test1wp8dxelqs77z2pjp0d7kke4e0ejygn85a5n68xww096dr9q3sss9m";
const recordedScriptHash =
  "4ed367e087bc2506417b7d6b66b97e64444cf4ed27a399ce7974d194";
const recordedAssetName =
  "9e3c09556968fe1b0d7efc47bfdedbe17f909210ae9effa75205163593f8fe46";

const rebased = (text: string): string => {
  const replaced = text
    .replaceAll(recordedWalletAddress, walletAddress)
    .replaceAll(recordedScriptHash, addressVector.scriptHash)
    .replaceAll(recordedAssetName, checkpointAsset.name);
  if (replaced === text || replaced.includes(recordedWalletAddress))
    throw new Error("the recording is not of the wallet this world rebases");
  return replaced;
};

/** The answers recorded from preprod: the tip, the protocol parameters, the wallet's outputs, the vault's, the holder. */
export const recording: Recording = JSON.parse(
  rebased(read("fixtures/preprod/recordings/wallet-v1.json")),
);

export const blueprintCode = (): string => {
  const path = process.env.SCKW_BLUEPRINT;
  if (!path)
    throw new Error("SCKW_BLUEPRINT must name the blueprint of the script");
  return (
    JSON.parse(readFileSync(path, "utf8")) as {
      validators: { title: string; compiledCode: string }[];
    }
  ).validators.find((v) => v.title === "wallet.wallet.spend")!.compiledCode;
};

export const wallet = (): WalletContext => ({
  parameters,
  compiledCode: blueprintCode(),
  address: walletAddress,
});

/** The vault Singular wrote, with the passphrase that opens it: a throwaway key of a development demonstration. */
export const fixtureVaultPath = new URL(
  "fixtures/vault/singular-alice.vault",
  root,
).pathname;
export const fixturePassphrase = read(
  "fixtures/vault/singular-alice.passphrase",
);
export const fixtureVault = (): Vault =>
  openVault(fixtureVaultPath, fixturePassphrase);

/**
 * The address of the vault's key, derived here with the age library and the serialization library and not with the
 * program's own vault code, so that a test of the program's address has an independent answer.
 */
export const independentVaultAddress = async (): Promise<string> => {
  const decrypter = new Decrypter();
  decrypter.addPassphrase(fixturePassphrase);
  const envelope = JSON.parse(
    new TextDecoder().decode(
      await decrypter.decrypt(readFileSync(fixtureVaultPath)),
    ),
  ) as { cborHex: string };
  const key = C.PrivateKey.from_normal_bytes(
    Buffer.from(envelope.cborHex.slice(4), "hex"),
  );
  return C.EnterpriseAddress.new(
    0,
    C.Credential.from_keyhash(key.to_public().hash()),
  )
    .to_address()
    .to_bech32();
};

const recorded = koios(replayTransport(recording));

/** The datum of the checkpoint as the recorded answer holds it, in hexadecimal. */
export const recordedCheckpoint = async (): Promise<ChainOutput> => {
  const [holder] = await recorded.holdersOf(
    checkpointAsset.policy,
    checkpointAsset.name,
  );
  if (!holder) throw new Error("the recording holds no checkpoint");
  return holder;
};

// ------------------------------------------------------------------ an attestation of the recorded checkpoint

/** The domain tag of the token name, read from the pinned release's library that hashes it. */
const attestationDomain = (): string => {
  const release = process.env.SCKW_PINNED_RELEASE;
  if (!release)
    throw new Error("SCKW_PINNED_RELEASE must name the pinned release");
  const source = readFileSync(
    join(release, "onchain/lib/cardano_keri/freshness.ak"),
    "utf8",
  );
  const found = /pub const attestation_domain: ByteArray =\s*"([^"]+)"/.exec(
    source,
  );
  if (!found) throw new Error("the pinned release names no attestation domain");
  return found[1]!;
};

type DetailedNode = any;

const dataOf = (n: DetailedNode): PlutusData => {
  if (n.int !== undefined) return BigInt(n.int);
  if (n.bytes !== undefined) return fromHex(n.bytes);
  if (Array.isArray(n.list)) return n.list.map(dataOf);
  if (Array.isArray(n.fields))
    return constr(Number(n.constructor), ...n.fields.map(dataOf));
  throw new Error("a datum node of a kind the world does not read");
};

/**
 * An attestation of the state a checkpoint datum holds, as the release's minting makes one: the token is named by the hash of the
 * facts record, and the output that holds it carries the record as its inline datum. The facts are read from the checkpoint's datum
 * (identifier, establishment event, current keys, next-key commitments) and from the parameters (the registry's name); the name is
 * computed here from the record, never typed.
 */
export type AttestationOptions = {
  /** The output index the attestation sits at, so that several attestations are different outputs. */
  index?: number;
  /** The identifier the facts name, as the datum writes it, instead of the checkpoint's. */
  identifier?: Uint8Array;
  /** The registry the facts name, in hexadecimal, instead of the wallet's. */
  registry?: string;
  /** The domain tag the facts carry, instead of the release's. */
  domain?: string;
  /** The name of the token the output holds, instead of the hash of the facts. */
  tokenName?: string;
};

export const attestationOf = (
  checkpoint: ChainOutput,
  attestedAtMilliseconds: number,
  holder = "66".repeat(28),
  options: AttestationOptions = {},
): ChainOutput => {
  const datum = JSON.parse(
    C.PlutusData.from_hex(checkpoint.datum!).to_json(
      C.PlutusDatumSchema.DetailedSchema,
    ),
  );
  const [aid, sn, , , , , , , keys] = datum.fields[0].fields;
  const [current, currentThreshold, next, nextThreshold] = keys.fields;
  const record = constr(
    0,
    utf8(options.domain ?? attestationDomain()),
    fromHex(options.registry ?? registryName(parameters)),
    options.identifier ?? dataOf(aid),
    dataOf(sn),
    fromHex("d1".repeat(32)),
    dataOf(sn),
    constr(0, dataOf(current), dataOf(currentThreshold)),
    constr(0, dataOf(next), dataOf(nextThreshold)),
    BigInt(attestedAtMilliseconds),
    1n,
  );
  const encoded = encodePlutusData(record);
  const name = options.tokenName ?? hex(blake2b(encoded, { dkLen: 32 }));
  return {
    reference: { transactionId: "a7".repeat(32), index: options.index ?? 0 },
    address: C.EnterpriseAddress.new(
      0,
      C.Credential.from_keyhash(C.Ed25519KeyHash.from_hex(holder)),
    )
      .to_address()
      .to_bech32(),
    lovelace: 2_000_000n,
    assets: [{ policy: parameters.attestationPolicy, name, quantity: 1n }],
    datum: hex(encoded),
  };
};

const key = (r: { transactionId: string; index: number }): string =>
  `${r.transactionId}#${r.index}`;

// ------------------------------------------------------------------ a ledger of outputs, and Aiken as the evaluator

const toCsl = (o: ChainOutput): C.TransactionOutput => {
  const value = C.Value.new(C.BigNum.from_str(o.lovelace.toString()));
  if (o.assets.length > 0) {
    const multi = C.MultiAsset.new();
    for (const a of o.assets) {
      const policy = C.ScriptHash.from_hex(a.policy);
      const assets = multi.get(policy) ?? C.Assets.new();
      assets.insert(
        C.AssetName.new(Buffer.from(a.name, "hex")),
        C.BigNum.from_str(a.quantity.toString()),
      );
      multi.insert(policy, assets);
    }
    value.set_multiasset(multi);
  }
  const out = C.TransactionOutput.new(C.Address.from_bech32(o.address), value);
  if (o.datum !== undefined)
    out.set_plutus_data(C.PlutusData.from_hex(o.datum));
  if (o.datumHash !== undefined)
    out.set_data_hash(C.DataHash.from_hex(o.datumHash));
  return out;
};

const cborArray = (items: Uint8Array[]): Uint8Array => {
  const header =
    items.length < 24 ? [0x80 | items.length] : [0x98, items.length];
  return Buffer.concat([Buffer.from(header), ...items]);
};

/** A transaction whose Plutus script ran under Aiken, with the answer in the shape the provider gives. */
export const evaluateWithAiken = (
  transactionHex: string,
  resolved: ChainOutput[],
  tip: { slot: number; timeMilliseconds: number },
): Evaluation => {
  const aiken = process.env.SCKW_AIKEN;
  if (!aiken) throw new Error("SCKW_AIKEN must name the aiken executable");
  const directory = mkdtempSync(join(tmpdir(), "sckw-simulate-"));
  const tx = C.Transaction.from_hex(transactionHex);
  const body = tx.body();
  const wanted = new Map<string, ChainOutput>(
    resolved.map((o) => [key(o.reference), o]),
  );
  const references: C.TransactionInput[] = [];
  for (const list of [body.inputs(), body.reference_inputs()]) {
    for (let i = 0; list && i < list.len(); i++) {
      const input = (list as C.TransactionInputs).get(i);
      references.push(input);
    }
  }
  const outputs = references.map((i) => {
    const found = wanted.get(`${i.transaction_id().to_hex()}#${i.index()}`);
    if (!found)
      throw new Error(
        `no resolved output for ${i.transaction_id().to_hex()}#${i.index()}`,
      );
    return toCsl(found);
  });
  writeFileSync(join(directory, "tx.cbor"), transactionHex);
  writeFileSync(
    join(directory, "inputs.cbor"),
    Buffer.from(cborArray(references.map((i) => i.to_bytes()))).toString("hex"),
  );
  writeFileSync(
    join(directory, "outputs.cbor"),
    Buffer.from(cborArray(outputs.map((o) => o.to_bytes()))).toString("hex"),
  );
  const run = spawnSync(
    aiken,
    [
      "tx",
      "simulate",
      "--slot-length",
      "1000",
      "--zero-slot",
      "0",
      "--zero-time",
      String(tip.timeMilliseconds - tip.slot * 1000),
      join(directory, "tx.cbor"),
      join(directory, "inputs.cbor"),
      join(directory, "outputs.cbor"),
    ],
    { encoding: "utf8", env: { ...process.env, NO_COLOR: "1" } },
  );
  const text = `${run.stdout}${run.stderr}`.replace(/\u001b\[[0-9;]*m/g, "");
  const spends = tx.witness_set().redeemers()?.len() ?? 0;
  if (run.status !== 0) {
    // Only the validator's own refusal is a refusal. Anything else (an unreadable transaction, an input the test did not
    // resolve, a missing script) is a failure of the instrument and must not stand as a verdict.
    const refused =
      /failed script execution\s+Spend\[\d+\] the validator crashed \/ exited prematurely/.test(
        text,
      );
    if (!refused)
      throw new Error(
        `the simulator gave no verdict from the validator: ${text.trim().slice(0, 1500)}`,
      );
    return {
      ok: false,
      reason: `the validator refused: ${text.trim().slice(0, 600)}`,
    };
  }
  for (let at = 0; at < spends; at++)
    if (!text.includes(`Evaluating Spend[${at}]`))
      throw new Error(
        `the simulator did not run spend ${at}: ${text.trim().slice(0, 600)}`,
      );
  const budgets: Budget[] = [];
  const reported = JSON.parse(run.stdout);
  if (reported.length !== spends)
    throw new Error(`${reported.length} budgets for ${spends} redeemers`);
  for (const r of reported as {
    mem: number | string;
    cpu: number | string;
    index?: number;
  }[])
    budgets.push({
      index: r.index ?? budgets.length,
      memory: BigInt(r.mem),
      steps: BigInt(r.cpu),
    });
  return { ok: true, budgets };
};

export type World = {
  chain: Chain;
  /** Every transaction handed to `submit`, in order. */
  submitted: string[];
  /** What happened to transactions, in order: `submitted:<id>` when the provider took one, `confirmed:<id>` when the ledger applied it. */
  events: string[];
  /** Every transaction handed to `evaluate`, and what the script said. */
  evaluated: { hex: string; evaluation: Evaluation }[];
  /** The outputs currently unspent, by reference. */
  outputs: Map<string, ChainOutput>;
};

export type WorldChanges = {
  /** Rewrite the checkpoint output (a changed datum, for instance) before the wallet sees it. */
  checkpoint?: (output: ChainOutput) => ChainOutput | undefined;
  /** Replace the wallet's recorded outputs. */
  walletOutputs?: (recorded: ChainOutput[]) => ChainOutput[];
  /**
   * The attestations the chain holds instead of the one the world serves by default (a fresh attestation of the checkpoint, stated a
   * minute before the tip). `attest` makes one of a checkpoint datum, stated at an instant, as the release's minting makes it.
   */
  attestations?: (context: {
    checkpoint: ChainOutput;
    tip: { slot: number; timeMilliseconds: number };
    attest: (
      of: ChainOutput,
      statedMilliseconds: number,
      options?: AttestationOptions,
    ) => ChainOutput;
  }) => ChainOutput[];
};

/**
 * The recorded chain with a small ledger in front of it: a submitted transaction spends its inputs and creates its
 * outputs, so that the program can merge and then see the result, and evaluation runs the compiled script under Aiken.
 */
export const makeWorld = async (changes: WorldChanges = {}): Promise<World> => {
  const tip = await recorded.tip();
  const outputs = new Map<string, ChainOutput>();
  const add = (list: ChainOutput[]) => {
    for (const o of list) outputs.set(key(o.reference), o);
  };
  const walletOutputs = await recorded.outputsAt(walletAddress);
  add(
    changes.walletOutputs
      ? changes.walletOutputs(walletOutputs)
      : walletOutputs,
  );
  add(await recorded.outputsAt(await independentVaultAddress()));
  const checkpoint = await recordedCheckpoint();
  const rewritten = changes.checkpoint
    ? changes.checkpoint(checkpoint)
    : checkpoint;
  if (rewritten) add([rewritten]);
  // an attestation of the state of the checkpoint the world serves (the recorded one, or the one a test rewrites to sign with a throwaway key), stated a minute before the tip
  const stated = tip.timeMilliseconds - 60_000;
  const attestation = (() => {
    // a rewritten datum that is not a live checkpoint (termination pending) has no state to attest: the recorded one is attested
    try {
      return attestationOf(rewritten ?? checkpoint, stated);
    } catch {
      return attestationOf(checkpoint, stated);
    }
  })();
  add(
    changes.attestations
      ? changes.attestations({
          checkpoint: rewritten ?? checkpoint,
          tip,
          attest: (of, stated, options) =>
            attestationOf(of, stated, undefined, options),
        })
      : [attestation],
  );
  /** The ledger takes a transaction: its inputs are spent and its outputs exist. */
  const apply = (hex: string): void => {
    const tx = C.Transaction.from_hex(hex);
    const body = tx.body();
    const id = C.FixedTransaction.new_from_body_bytes(body.to_bytes())
      .transaction_hash()
      .to_hex();
    const inputs = body.inputs();
    for (let i = 0; i < inputs.len(); i++)
      outputs.delete(
        `${inputs.get(i).transaction_id().to_hex()}#${inputs.get(i).index()}`,
      );
    const made = body.outputs();
    for (let i = 0; i < made.len(); i++) {
      const o = made.get(i);
      const value = o.amount();
      const assets: ChainOutput["assets"] = [];
      const multi = value.multiasset();
      if (multi) {
        const policies = multi.keys();
        for (let p = 0; p < policies.len(); p++) {
          const policy = policies.get(p);
          const named = multi.get(policy)!;
          const names = named.keys();
          for (let n = 0; n < names.len(); n++)
            assets.push({
              policy: policy.to_hex(),
              name: Buffer.from(names.get(n).name()).toString("hex"),
              quantity: BigInt(named.get(names.get(n))!.to_str()),
            });
        }
      }
      const datum = o.plutus_data();
      outputs.set(`${id}#${i}`, {
        reference: { transactionId: id, index: i },
        address: o.address().to_bech32(),
        lovelace: BigInt(value.coin().to_str()),
        assets,
        ...(datum ? { datum: datum.to_hex() } : {}),
      });
    }
  };
  const pending = new Map<string, { hex: string; asked: number }>();
  const world: World = {
    chain: undefined as unknown as Chain,
    submitted: [],
    events: [],
    evaluated: [],
    outputs,
  };
  world.chain = {
    tip: () => recorded.tip(),
    parameters: () => recorded.parameters(),
    outputsAt: async (address) =>
      [...outputs.values()].filter((o) => o.address === address),
    holdersOf: async (policy, name) =>
      [...outputs.values()].filter((o) =>
        o.assets.some((a) => a.policy === policy && a.name === name),
      ),
    holdersOfPolicy: async (policy) =>
      [...outputs.values()].filter((o) =>
        o.assets.some((a) => a.policy === policy),
      ),
    evaluate: async (hex) => {
      const evaluation = evaluateWithAiken(hex, [...outputs.values()], tip);
      world.evaluated.push({ hex, evaluation });
      return evaluation;
    },
    submit: async (hex) => {
      const id = C.FixedTransaction.new_from_body_bytes(
        C.Transaction.from_hex(hex).body().to_bytes(),
      )
        .transaction_hash()
        .to_hex();
      world.submitted.push(hex);
      pending.set(id, { hex, asked: 0 });
      world.events.push(`submitted:${id}`);
      return id;
    },
    confirmations: async (id) => {
      const waiting = pending.get(id);
      if (waiting === undefined) return 1;
      // the first look finds it only in the pool; the second finds it in a block, and only then does the ledger change
      if (waiting.asked++ === 0) return 0;
      pending.delete(id);
      apply(waiting.hex);
      world.events.push(`confirmed:${id}`);
      return 1;
    },
  };
  return world;
};
