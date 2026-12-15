#!/usr/bin/env node
//// Tool, not a guarantee: runs one scripted identity through the whole journey on preprod, unattended: a registry, the identity's
//// registration, the attestation policy, the wallet funded, an attestation minted from replies the run signs, and a payment that reads
//// it. It holds the keys of the identity and of its witnesses, so the "wallet app" and the witnesses are the run itself. No check
//// cites a live run; the record it writes is what the documentation's tests read.
////
//// Every secret is read from, and written to, a path: the payment key, the Koios token, and the files of the run's own secrets under
//// SECRETS (the identity's and witnesses' seeds, the vault passphrase). Nothing secret is printed, put on a command line or logged.
//// It can be run again after a stop: each step that finished is kept in the state file of the work folder and is skipped.

import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import * as C from "@emurgo/cardano-serialization-lib-nodejs";
import { checkpointHolder, readBalance } from "../../src/balance.js";
import type { Chain } from "../../src/chain/chain.js";
import { koios } from "../../src/chain/koios.js";
import { httpTransport } from "../../src/chain/transport.js";
import { registryName } from "../../src/checkpoint.js";
import { fromHex, hex } from "../../src/layouts/bytes.js";
import { walletAddress } from "../../src/layouts/wallet-address.js";
import type { WalletParameters } from "../../src/layouts/wallet-address.js";
import { pay, type Approver } from "../../src/pay.js";
import { Refusal } from "../../src/refusal.js";
import { signUnsigned, type WalletContext } from "../../src/transactions.js";
import { signerFromSeed, type Signer } from "../../src/vectors/signer.js";
import { openVault } from "../../src/vault.js";
import { inception, reply } from "../devnet/keri.js";
import type { ChainAnswers, PreprodRecord } from "../support/preprod-record.js";

const need = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} must be set`);
  return value;
};
const ckeriBin = need("PREPROD_CKERI");
const singularBin = need("PREPROD_SINGULAR");
const blueprintFile = need("SCKW_BLUEPRINT");
const work = need("PREPROD_WORK");
const repository = need("PREPROD_REPOSITORY");
const paymentKeyFile = join(
  homedir(),
  ".secrets/cardano-keri-preprod/payment.skey",
);
const tokenFile = join(homedir(), ".secrets/koios");
const secrets = join(homedir(), ".secrets/cardano-keri-preprod-scripted");
const koiosUrl = "https://preprod.koios.rest/api/v1";

mkdirSync(work, { recursive: true });
mkdirSync(secrets, { recursive: true, mode: 0o700 });
const logFile = join(work, "run.log");
const say = (line: string): void => {
  const text = `${new Date().toISOString()}  ${line}`;
  console.log(text);
  appendFileSync(logFile, `${text}\n`);
};
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

// ------------------------------------------------------------------ the state of the run: ids and public facts only

type Listed = { role: string; id: string; what: string };
type State = {
  transactions: Listed[];
  stateToken?: string;
  aid?: string;
  vaultAddress?: string;
  walletAddress?: string;
  attestationPolicy?: string;
  recorded?: boolean;
  minted?: boolean;
  paid?: boolean;
  [step: string]: unknown;
};
const stateFile = join(work, "state.json");
const state: State = existsSync(stateFile)
  ? (JSON.parse(readFileSync(stateFile, "utf8")) as State)
  : { transactions: [] };
const save = (): void =>
  writeFileSync(stateFile, JSON.stringify(state, null, 2));
const listed = (
  role: string,
  id: string,
  what: string,
  subject?: string,
): void => {
  if (state.transactions.some((t) => t.id === id)) return;
  state.transactions.push({
    role,
    id,
    what,
    ...(subject === undefined ? {} : { subject }),
  });
  save();
  say(`${role}: ${id}`);
};

// ------------------------------------------------------------------ the secrets of the run, in files only this user can read

type Secrets = {
  key: string;
  next: string;
  witnessA: string;
  witnessB: string;
  passphrase: string;
};
const secretsFile = join(secrets, "scripted.json");
if (!existsSync(secretsFile)) {
  const made: Secrets = {
    key: randomBytes(32).toString("hex"),
    next: randomBytes(32).toString("hex"),
    witnessA: randomBytes(32).toString("hex"),
    witnessB: randomBytes(32).toString("hex"),
    passphrase: randomBytes(24).toString("hex"),
  };
  writeFileSync(secretsFile, JSON.stringify(made), { mode: 0o600 });
}
chmodSync(secretsFile, 0o600);
const mine = JSON.parse(readFileSync(secretsFile, "utf8")) as Secrets;
const key: Signer = signerFromSeed(fromHex(mine.key));
const next: Signer = signerFromSeed(fromHex(mine.next));
const witnesses: Signer[] = [mine.witnessA, mine.witnessB].map((s) =>
  signerFromSeed(fromHex(s)),
);
const icp = inception({ keys: [key], next: [next], witnesses, toad: 2 });
state.aid = icp.said;
save();
writeFileSync(join(work, "inception.cesr"), icp.message);

const token = readFileSync(tokenFile, "utf8").trim();
const transport = httpTransport(koiosUrl, token);
const chain: Chain = koios(transport);

// ------------------------------------------------------------------ the programs: only paths, flags and the files of the run

const run = (
  program: string,
  args: string[],
  options: { input?: string; fd3?: boolean } = {},
): { status: number; stdout: string; stderr: string } => {
  const result = spawnSync(program, args, {
    cwd: work,
    encoding: "utf8",
    input: options.input,
    stdio: ["pipe", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
  });
  return {
    status: result.status ?? 1,
    stdout: result.stdout,
    stderr: result.stderr,
  };
};
const common = [
  "--koios-url",
  koiosUrl,
  "--network-magic",
  "1",
  "--koios-token-file",
  tokenFile,
  "--wallet-skey",
  paymentKeyFile,
];
/** One ckeri command, its answer kept in a file of the work folder (it holds ids and public keys only). */
const ckeri = (
  name: string,
  args: string[],
): { raw: string } & Record<string, unknown> => {
  const r = run(ckeriBin, [...args, ...common]);
  writeFileSync(
    join(work, `${name}.out`),
    `${r.stdout}\n--- stderr\n${r.stderr}`,
  );
  const json = (
    r.stdout.trim().startsWith("{") ? JSON.parse(r.stdout) : {}
  ) as Record<string, unknown>;
  if (r.status !== 0 || json.outcome === "client-refusal")
    throw new Error(
      `ckeri ${args.slice(0, 2).join(" ")} failed (${r.status}): ${String(json.reason ?? r.stderr).slice(0, 600)}`,
    );
  return { ...json, raw: r.stdout };
};

/** The transactions a receipt lists as included, with the step each one was, in the order the receipt gives. */
const submissionsOf = (text: string): { step: string; tx: string }[] =>
  (
    JSON.parse(text) as { submissions?: { step: string; tx: string }[] }
  ).submissions?.map(({ step, tx }) => ({ step, tx })) ?? [];

const confirmed = async (id: string, minutes = 10): Promise<void> => {
  for (let i = 0; i < minutes * 6; i++) {
    if ((await chain.confirmations(id)) >= 1) return;
    await sleep(10_000);
  }
  throw new Error(`${id} was not confirmed within ${minutes} minutes`);
};

// ------------------------------------------------------------------ the clock the replies are dated by

{
  const tip = await chain.tip();
  const skew = Date.now() - tip.timeMilliseconds;
  say(
    `the host clock is ${Math.round(skew / 1000)} seconds ahead of the chain tip's block time`,
  );
}

// ------------------------------------------------------------------ the vault: a key made for this run, funded below

const vaultFile = join(repository, "fixtures/vault/singular-alice.vault");
const vault = openVault(
  vaultFile,
  readFileSync(
    join(repository, "fixtures/vault/singular-alice.passphrase"),
    "utf8",
  ),
);
state.vaultAddress = vault.address(0);
save();

// ------------------------------------------------------------------ the registry, the identity in it, and the attestation policy

if (state.deployed === undefined) {
  say("deploying a registry");
  const deployed = ckeri("deploy", [
    "registry",
    "deploy",
    "--registration-cost",
    "1000000",
    "--minimum-tip",
    "500000",
    "--process-time",
    "360000",
    "--booking-width",
    "210000",
    "--minimum-ada",
    "2000000",
    "--max-equivocators",
    "1",
  ]);
  state.stateToken = deployed.stateToken as string;
  for (const { step, tx } of submissionsOf(deployed.raw))
    if (step === "create-registry")
      listed(
        "registry-created",
        tx,
        "The creation of the registry: its state token is minted",
      );
    else {
      // the deployment's own record says which script each publication created, by the transaction of its output
      const references = JSON.parse(
        readFileSync(join(work, "reference-outputs.json"), "utf8"),
      ) as Record<string, { output?: { transaction_id: string } }>;
      const subject = Object.entries(references).find(
        ([, v]) => v?.output?.transaction_id === tx,
      )?.[0];
      if (subject === undefined)
        throw new Error(
          `the deployment's record names no script made by ${tx}`,
        );
      listed(
        "registry-script-published",
        tx,
        `The registry's ${subject === "state" ? "state script" : subject.replaceAll("_", " ")} published as a reference script`,
        subject,
      );
    }
  state.deployed = true;
  save();
}
const stateToken = state.stateToken!;

if (state.registered === undefined) {
  say("booking the registration");
  const booked = ckeri("register", [
    "registry",
    "register",
    "--state-token",
    stateToken,
    "--kli-export",
    join(work, "inception.cesr"),
    "--deposit",
    "75000000",
  ]);
  for (const { step, tx } of submissionsOf(booked.raw))
    if (step.endsWith("-1"))
      listed(
        "registration-prepared",
        tx,
        "The preparation of the registration: a proof minted into the payer's output",
      );
    else
      listed(
        "registration-booked",
        tx,
        "The booking of the identity's registration",
      );
  state.pending = (JSON.parse(booked.raw) as { "booking-output": string })[
    "booking-output"
  ];
  state.registered = true;
  save();
}

if (state.folded === undefined) {
  say("folding the booking into the registry");
  const limit = Date.now() + 5.5 * 60_000;
  for (;;) {
    try {
      const folded = ckeri("fold", [
        "registry",
        "fold",
        "--state-token",
        stateToken,
        "--pending",
        state.pending as string,
      ]);
      for (const { tx } of submissionsOf(folded.raw))
        listed(
          "registration-folded",
          tx,
          "The fold that gave the identity its checkpoint",
        );
      break;
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      if (Date.now() > limit) throw error;
      say(`the fold is not possible yet: ${text.slice(0, 160)}`);
      await sleep(20_000);
    }
  }
  state.folded = true;
  save();
}

if (state.published === undefined) {
  say("publishing the attestation policy");
  const published = ckeri("publish", [
    "attestation",
    "publish",
    "--state-token",
    stateToken,
    "--attestation-reference-out",
    join(work, "attestation-reference.json"),
  ]);
  for (const { tx } of submissionsOf(published.raw))
    listed(
      "attestation-policy-published",
      tx,
      "The attestation policy published as a reference script",
    );
  state.published = true;
  save();
}

// ------------------------------------------------------------------ the wallet of the identity

const [statePolicy] = stateToken.split(".") as [string];
const identity = JSON.parse(
  readFileSync(join(work, "release-identity.json"), "utf8"),
);
const references = JSON.parse(
  readFileSync(join(work, "reference-outputs.json"), "utf8"),
);
const attestationReference = JSON.parse(
  readFileSync(join(work, "attestation-reference.json"), "utf8"),
) as { policy: string };
const attestationWindowMinutes = 15;
const parameters: WalletParameters = {
  network: 0,
  statePolicy,
  seed: {
    transactionId: identity.seed.transaction_id as string,
    index: identity.seed.index as number,
  },
  identifier: state.aid!,
  checkpointCredential: identity.checkpoint_validator as string,
  windowMilliseconds: 300_000,
  applicationPolicy: references.application.script_hash as string,
  attestationPolicy: attestationReference.policy,
  attestationWindowMinutes,
};
if (!stateToken.endsWith(`.${registryName(parameters)}`))
  throw new Error(
    "the wallet derives another registry name than the one ckeri deployed",
  );
const compiledCode = (
  JSON.parse(readFileSync(blueprintFile, "utf8")) as {
    validators: { title: string; compiledCode: string }[];
  }
).validators.find((v) => v.title === "wallet.wallet.spend")!.compiledCode;
const wallet: WalletContext = {
  parameters,
  compiledCode,
  address: walletAddress(compiledCode, parameters).address,
};
state.walletAddress = wallet.address;
state.attestationPolicy = parameters.attestationPolicy;
writeFileSync(
  join(work, "wallet-parameters.json"),
  JSON.stringify(parameters, null, 2),
);
save();
say(`the wallet is ${wallet.address}`);

// ------------------------------------------------------------------ funds: the wallet and the vault, from the payment key, in one transaction

if (state.funded === undefined) {
  say("funding the wallet and the vault");
  const big = (n: bigint | number): C.BigNum => C.BigNum.from_str(String(n));
  const p = await chain.parameters();
  const tip = await chain.tip();
  const payer = C.Address.from_bech32(
    readFileSync(
      join(homedir(), ".secrets/cardano-keri-preprod/payment.addr"),
      "utf8",
    ).trim(),
  );
  const config = C.TransactionBuilderConfigBuilder.new()
    .fee_algo(C.LinearFee.new(big(p.minFeeA), big(p.minFeeB)))
    .pool_deposit(big(500_000_000n))
    .key_deposit(big(2_000_000n))
    .max_value_size(p.maxValueSize)
    .max_tx_size(p.maxTransactionSize)
    .coins_per_utxo_byte(big(p.coinsPerUtxoByte))
    .ex_unit_prices(
      C.ExUnitPrices.new(
        C.UnitInterval.new(big(0), big(1)),
        C.UnitInterval.new(big(0), big(1)),
      ),
    )
    .ref_script_coins_per_byte(C.UnitInterval.new(big(0), big(1)))
    .build();
  const builder = C.TransactionBuilder.new(config);
  const [largest] = (await chain.outputsAt(payer.to_bech32()))
    .filter((o) => o.assets.length === 0 && o.datum === undefined)
    .sort((a, b) =>
      a.lovelace === b.lovelace ? 0 : a.lovelace > b.lovelace ? -1 : 1,
    );
  builder.add_regular_input(
    payer,
    C.TransactionInput.new(
      C.TransactionHash.from_hex(largest!.reference.transactionId),
      largest!.reference.index,
    ),
    C.Value.new(big(largest!.lovelace)),
  );
  // the shape the recorded fixtures have always had: three outputs at the wallet (the vault of the fixtures already holds its own)
  for (const [to, ada] of [
    [wallet.address, 10],
    [wallet.address, 6],
    [wallet.address, 4],
  ] as const)
    builder.add_output(
      C.TransactionOutput.new(
        C.Address.from_bech32(to),
        C.Value.new(big(ada * 1_000_000)),
      ),
    );
  builder.set_ttl_bignum(big(tip.slot + 1000));
  builder.add_change_if_needed(payer);
  const tx = builder.build_tx();
  const id = C.FixedTransaction.new_from_body_bytes(tx.body().to_bytes())
    .transaction_hash()
    .to_hex();
  const seed = fromHex(
    (
      JSON.parse(readFileSync(paymentKeyFile, "utf8")) as { cborHex: string }
    ).cborHex.slice(4),
  );
  const payerKey = signerFromSeed(seed);
  const signed = signUnsigned(
    { hex: tx.to_hex(), id, fee: 0n, validUntilSlot: 0, validUntilTime: "" },
    { publicKey: payerKey.publicKey, signature: payerKey.sign(fromHex(id)) },
  );
  await chain.submit(signed);
  listed(
    "wallet-funded",
    id,
    "Test ADA sent to the wallet, as three outputs of 10, 6 and 4 ADA",
  );
  await confirmed(id);
  state.funded = id;
  save();
}

// ------------------------------------------------------------------ wait until the program sees what it needs: the checkpoint usable, the outputs

if (!state.recorded)
  say(
    "waiting for the checkpoint to be old enough and the outputs to be listed",
  );
for (let i = 0; i < 180 && !state.recorded; i++) {
  try {
    const balance = await readBalance({ chain, wallet });
    if (balance.checkpoint.usable && balance.outputs.length === 3) break;
  } catch (error) {
    say(
      `not yet: ${(error instanceof Error ? error.message : String(error)).slice(0, 160)}`,
    );
  }
  await sleep(10_000);
  if (i === 179) throw new Error("the wallet never became ready");
}

// ------------------------------------------------------------------ the recording of what the program asks, before anything is spent

if (!state.recorded) {
  const holder = (await checkpointHolder(chain, wallet))!;
  const asset = holder.assets.find((a) => a.policy === statePolicy)!;
  const out = join(work, "wallet-v1.json");
  const recorded = run(process.execPath, [
    join(repository, "offchain/dist/src/tools/record.js"),
    koiosUrl,
    out,
    "--token-file",
    tokenFile,
    "--address",
    wallet.address,
    "--address",
    state.vaultAddress!,
    "--asset",
    `${asset.policy}.${asset.name}`,
    "--transaction",
    state.funded as string,
  ]);
  if (recorded.status !== 0)
    throw new Error(`the recording failed: ${recorded.stderr.slice(0, 300)}`);
  say(
    `recorded what the program asks of the chain, with the checkpoint output ${holder.reference.transactionId}#${holder.reference.index}`,
  );
  state.recorded = true;
  state.checkpoint = `${holder.reference.transactionId}#${holder.reference.index}`;
  save();
}

// ------------------------------------------------------------------ an attestation, from replies the run's witnesses sign

if (!state.minted) {
  say("minting an attestation from the replies of the scripted witnesses");
  const now = Date.now();
  writeFileSync(
    join(work, "replies.cesr"),
    Buffer.concat(
      witnesses.map((witness) =>
        reply({
          witness,
          aid: state.aid!,
          event: icp,
          witnesses,
          answeredMs: now - 1000,
          firstSeenMs: now - 6000,
        }),
      ),
    ),
  );
  const minted = ckeri("mint", [
    "attestation",
    "mint",
    "--state-token",
    stateToken,
    "--aid",
    state.aid!,
    "--replies",
    join(work, "replies.cesr"),
    "--attestation-reference",
    join(work, "attestation-reference.json"),
  ]);
  for (const { tx } of submissionsOf(minted.raw))
    listed(
      "attestation-minted",
      tx,
      "The attestation of the checkpoint, minted from the witnesses' replies",
    );
  state.minted = true;
  save();
}

// ------------------------------------------------------------------ the payment: the program merges the three outputs, then pays, reading the attestation

if (!state.paid) {
  const approver: Approver = {
    approve: async (text) => {
      say("the scripted identity signs the text of the payment");
      return key.sign(text);
    },
  };
  const destination = state.vaultAddress!;
  const limit = Date.now() + 10 * 60_000;
  for (;;) {
    try {
      const result = await pay(
        {
          chain,
          vault,
          wallet,
          approver,
          report: (line) => say(`sckw: ${line}`),
          pollMilliseconds: 5_000,
          waitLimitMilliseconds: 600_000,
          explorer: (id) => `https://preprod.cexplorer.io/tx/${id}`,
        },
        { to: destination, amount: 4_000_000n },
      );
      for (const merge of result.merges)
        listed(
          "merge",
          merge,
          "The merge of the wallet's three outputs into one",
        );
      listed(
        "payment",
        result.transactionId,
        "The payment of 4 ADA, signed by the scripted identity, reading the attestation as a reference input",
      );
      state.paid = true;
      save();
      break;
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      // the provider lists a new attestation up to a few minutes after its block: until then the program refuses before it asks for a signature
      if (
        error instanceof Refusal &&
        /no attestation|attestation/.test(text) &&
        Date.now() < limit
      ) {
        say(`not yet: ${text.slice(0, 200)}`);
        await sleep(20_000);
        continue;
      }
      throw error;
    }
  }
}

// ------------------------------------------------------------------ the record: what the chain says about each transaction

if (state.paid) {
  const answers: ChainAnswers = {};
  for (let attempt = 0; attempt < 60; attempt++) {
    const response = await transport({
      method: "POST",
      path: "/tx_info",
      body: {
        _tx_hashes: state.transactions.map((t) => t.id),
        _inputs: true,
        _metadata: false,
        _assets: true,
        _withdrawals: false,
        _certs: false,
        _scripts: true,
        _bytecode: false,
      },
    });
    const rows = (response.body as ChainAnswers[string][] | undefined) ?? [];
    if (
      Array.isArray(rows) &&
      rows.length === state.transactions.length &&
      rows.every((r) => Number.isInteger(r.block_height))
    ) {
      for (const row of rows) answers[row.tx_hash] = row;
      break;
    }
    await sleep(10_000);
  }
  if (Object.keys(answers).length !== state.transactions.length)
    throw new Error("the chain did not give every transaction in a block");
  const record: PreprodRecord = {
    identity: { kind: "scripted", identifier: state.aid! },
    registry: {
      stateToken,
      scripts: Object.fromEntries(
        Object.entries(
          JSON.parse(
            readFileSync(join(work, "reference-outputs.json"), "utf8"),
          ) as Record<string, { script_hash?: string }>,
        )
          .filter(([, v]) => typeof v?.script_hash === "string")
          .map(([name, v]) => [name, v.script_hash!]),
      ),
    },
    wallet: { address: wallet.address, parameters },
    transactions: state.transactions,
  };
  writeFileSync(
    join(work, "preprod-spend.json"),
    JSON.stringify(record, null, 2) + "\n",
  );
  writeFileSync(
    join(work, "preprod-spend-chain.json"),
    JSON.stringify(answers, null, 2) + "\n",
  );
  say("the record and the chain's answers are written in the work folder");
}
