import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import {
  closeSync,
  cpSync,
  chmodSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import * as C from "@emurgo/cardano-serialization-lib-nodejs";
import { findAttestations, judgeWithin } from "../../src/attestation.js";
import { checkpointHolder, readBalance } from "../../src/balance.js";
import type { Chain, ChainOutput } from "../../src/chain/chain.js";
import { koios } from "../../src/chain/koios.js";
import { httpTransport } from "../../src/chain/transport.js";
import { registryName } from "../../src/checkpoint.js";
import { fromHex, hex, utf8 } from "../../src/layouts/bytes.js";
import { signedText } from "../../src/layouts/signed-text.js";
import { walletAddress } from "../../src/layouts/wallet-address.js";
import { pay, type Approver } from "../../src/pay.js";
import { Refusal } from "../../src/refusal.js";
import {
  buildPayment,
  isSpendableAda,
  signUnsigned,
  type WalletContext,
} from "../../src/transactions.js";
import { testSigner, type Signer } from "../../src/vectors/signer.js";
import { openVault } from "../../src/vault.js";
import { inception, reply, rotation } from "./keri.js";

// The accepted spend and each refusal, on a devnet node: the script of the wallet judges the attestation, and the program's own refusal
// before the signature is shown for the same case. Run by `nix run .#devnet-journey`; every program it runs is a path in the environment.

const need = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} must be set`);
  return value;
};
const ckeriBin = need("JOURNEY_CKERI");
const singularBin = need("JOURNEY_SINGULAR");
const devnetBin = need("JOURNEY_DEVNET");
const blueprint = JSON.parse(readFileSync(need("SCKW_BLUEPRINT"), "utf8")) as {
  validators: { title: string; compiledCode: string }[];
};
const compiledCode = blueprint.validators.find(
  (v) => v.title === "wallet.wallet.spend",
)!.compiledCode;

const passphrase = "journey-passphrase";
const windowMinutes = 3;
/** Slots in an epoch of the devnet: the node reads the time of a slot only up to the end of the epoch it is in, a little further at most. */
const epochLength = 500;
let failures = 0;
const ok = (what: string): void => console.log(`ok   ${what}`);
const check = (condition: boolean, what: string, detail = ""): void => {
  if (condition) ok(what);
  else {
    failures++;
    console.log(`FAIL ${what}${detail ? `: ${detail.slice(0, 2500)}` : ""}`);
  }
};

const work = mkdtempSync("/tmp/sckw-journey-");
const state = join(work, "state");
const children: ChildProcess[] = [];
const cleanup = (): void => {
  for (const c of children) c.kill();
  rmSync(work, { recursive: true, force: true });
};
process.on("exit", cleanup);
process.on("SIGINT", () => process.exit(130));

const passFile = join(work, "passphrase");
writeFileSync(passFile, `${passphrase}\n`, { mode: 0o600 });
const run = (
  program: string,
  args: string[],
  options: { input?: string; fd3?: boolean } = {},
): { status: number; stdout: string; stderr: string } => {
  const fd = options.fd3 ? openSync(passFile, "r") : undefined;
  const result = spawnSync(program, args, {
    cwd: work,
    encoding: "utf8",
    input: options.input,
    stdio: ["pipe", "pipe", "pipe", ...(fd === undefined ? [] : [fd])],
    env: { ...process.env, XDG_STATE_HOME: state },
    maxBuffer: 64 * 1024 * 1024,
  });
  if (fd !== undefined) closeSync(fd);
  return {
    status: result.status ?? 1,
    stdout: result.stdout,
    stderr: result.stderr,
  };
};

const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

// ------------------------------------------------------------------ the chain: a protocol 11 devnet whose epochs are 500 slots long

const vaultFile = join(work, "journey.vault");
const created = run(
  singularBin,
  [
    "wallet",
    "create",
    "--vault",
    vaultFile,
    "--network-magic",
    "42",
    "--passphrase-fd",
    "0",
  ],
  { input: `${passphrase}\n${passphrase}\n` },
);
if (created.status !== 0) throw new Error(`no vault: ${created.stderr}`);
const vault = openVault(vaultFile, passphrase);
const vaultAddress = vault.address(0);

const wrapper = readFileSync(realpathSync(devnetBin), "utf8");
const genesisSource = /E2E_GENESIS_DIR_PROTOCOL_11-'([^']+)'/.exec(
  wrapper,
)?.[1];
if (!genesisSource)
  throw new Error("the devnet command names no protocol 11 genesis");
const genesis = join(work, "genesis");
cpSync(genesisSource, genesis, { recursive: true });
chmodSync(genesis, 0o755);
const shelley = join(genesis, "shelley-genesis.json");
chmodSync(shelley, 0o644);
const shelleyGenesis = JSON.parse(readFileSync(shelley, "utf8"));
shelleyGenesis.epochLength = epochLength;
writeFileSync(shelley, JSON.stringify(shelleyGenesis));

mkdirSync(join(work, "evidence"));
const devnet = spawn(
  devnetBin,
  [
    "--protocol-version",
    "11",
    "--evidence-dir",
    join(work, "evidence"),
    "--fund-address",
    `${vaultAddress}:8:3000000000`,
  ],
  {
    cwd: work,
    env: {
      ...process.env,
      E2E_GENESIS_DIR_PROTOCOL_11: genesis,
      TMPDIR: "/tmp",
      XDG_STATE_HOME: state,
    },
    stdio: ["ignore", "pipe", "pipe"],
  },
);
children.push(devnet);
let output = "";
devnet.stdout!.on("data", (d) => (output += d));
let messages = "";
devnet.stderr!.on("data", (d) => (messages += d));
const settings = await (async () => {
  for (let i = 0; i < 200; i++) {
    const line = output.split("\n").find((l) => l.startsWith("{"));
    if (line && messages.includes("funded")) return JSON.parse(line);
    if (devnet.exitCode !== null)
      throw new Error(`the devnet stopped: ${output}`);
    await sleep(2000);
  }
  throw new Error("the devnet did not come up");
})();
const koiosUrl: string = settings.providerUrl;
const networkTime: string = settings.networkTimeDirectory;
ok(`the chain is up at ${koiosUrl}`);
// The devnet's provider is shaped like Koios and asks for the epoch of the parameters it is to give, which Koios's own answer does not need.
const direct = httpTransport(koiosUrl);
const provided = koios(async (request) => {
  if (request.path.startsWith("/epoch_params?limit=1")) {
    const tip = (await direct({ method: "GET", path: "/tip" })).body as {
      epoch_no: number;
    }[];
    return direct({
      ...request,
      path: `/epoch_params?_epoch_no=${tip[0]!.epoch_no}`,
    });
  }
  return direct(request);
});
// The devnet's provider does not map the evaluation endpoint, so the budget a payment declares is a ceiling above what the script costs on
// preprod, and the node, which runs the script when it takes the transaction, is the judge.
const submitted = new Map<string, string>();
const chain: Chain = {
  ...provided,
  tip: () => provided.tip(),
  parameters: () => provided.parameters(),
  outputsAt: (a) => provided.outputsAt(a),
  holdersOf: (p, n) => provided.holdersOf(p, n),
  holdersOfPolicy: (p) => provided.holdersOfPolicy(p),
  submit: (h) => {
    submitted.set(
      C.FixedTransaction.new_from_body_bytes(
        C.Transaction.from_hex(h).body().to_bytes(),
      )
        .transaction_hash()
        .to_hex(),
      h,
    );
    return provided.submit(h);
  },
  confirmations: (i) => provided.confirmations(i),
  evaluate: async () => ({
    ok: true,
    budgets: [{ index: 0, memory: 6_000_000n, steps: 3_000_000_000n }],
  }),
};

const chainArgs = [
  "--koios-url",
  koiosUrl,
  "--network-time",
  networkTime,
  "--network-magic",
  "42",
];
const ckeri = (
  args: string[],
  fd3 = true,
): Record<string, string> & { raw: string } => {
  const r = run(ckeriBin, args, { fd3 });
  const json = (
    r.stdout.trim().startsWith("{") ? JSON.parse(r.stdout) : {}
  ) as Record<string, string>;
  if (r.status !== 0 || json.outcome === "client-refusal")
    throw new Error(
      `ckeri ${args.slice(0, 2).join(" ")} failed: ${json.reason ?? r.stderr}`,
    );
  return { ...json, raw: r.stdout };
};
const signer = ["--vault", vaultFile, "--passphrase-fd", "3"];

// ------------------------------------------------------------------ a registry, an identity registered in it, and the attestation policy

const [first, second, third, witnessA, witnessB] = [1, 2, 3, 9, 10].map(
  testSigner,
) as [Signer, Signer, Signer, Signer, Signer];
const witnesses = [witnessA, witnessB];
const icp = inception({
  keys: [first],
  next: [second],
  witnesses,
  toad: 2,
});
const aid = icp.said;
const rot = rotation(aid, icp.said, 1, {
  keys: [second],
  next: [third],
  witnesses,
  toad: 2,
});
writeFileSync(join(work, "inception.cesr"), icp.message);
writeFileSync(
  join(work, "rotation.cesr"),
  Buffer.concat([icp.message, rot.message]),
);

const deployed = ckeri([
  "registry",
  "deploy",
  ...chainArgs,
  ...signer,
  "--registration-cost",
  "1000000",
  "--minimum-tip",
  "500000",
  "--process-time",
  "90000",
  "--booking-width",
  "60000",
  "--minimum-ada",
  "2000000",
  "--max-equivocators",
  "1",
]);
const stateToken = JSON.parse(deployed.raw).stateToken as string;
const [statePolicy] = stateToken.split(".") as [string];
ckeri([
  "registry",
  "register",
  ...chainArgs,
  "--state-token",
  stateToken,
  ...signer,
  "--kli-export",
  join(work, "inception.cesr"),
]);
ckeri([
  "registry",
  "fold",
  ...chainArgs,
  "--state-token",
  stateToken,
  ...signer,
]);
const published = ckeri([
  "attestation",
  "publish",
  ...chainArgs,
  "--state-token",
  stateToken,
  ...signer,
  "--attestation-reference-out",
  join(work, "attestation-reference.json"),
]);
void published;
const reference = JSON.parse(
  readFileSync(join(work, "attestation-reference.json"), "utf8"),
) as { policy: string };
const identity = JSON.parse(
  readFileSync(join(work, "release-identity.json"), "utf8"),
);
const references = JSON.parse(
  readFileSync(join(work, "reference-outputs.json"), "utf8"),
);
const parameters = {
  network: 0 as const,
  statePolicy,
  seed: {
    transactionId: identity.seed.transaction_id as string,
    index: identity.seed.index as number,
  },
  identifier: aid,
  checkpointCredential: identity.checkpoint_validator as string,
  windowMilliseconds: 0,
  applicationPolicy: references.application.script_hash as string,
  attestationPolicy: reference.policy,
  attestationWindowMinutes: windowMinutes,
};
check(
  stateToken.endsWith(`.${registryName(parameters)}`),
  "the wallet derives the name of the registry that ckeri deployed",
);
const wallet: WalletContext = {
  parameters,
  compiledCode,
  address: walletAddress(compiledCode, parameters).address,
};
ok(`the wallet is ${wallet.address}`);

// ------------------------------------------------------------------ the wallet is funded from the vault

const big = (n: bigint | number): C.BigNum => C.BigNum.from_str(String(n));
const fund = async (lovelace: bigint): Promise<void> => {
  const p = await chain.parameters();
  const tip = await chain.tip();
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
  const [largest] = (await chain.outputsAt(vaultAddress)).sort((a, b) =>
    a.lovelace === b.lovelace ? 0 : a.lovelace > b.lovelace ? -1 : 1,
  );
  const from = C.Address.from_bech32(vaultAddress);
  builder.add_regular_input(
    from,
    C.TransactionInput.new(
      C.TransactionHash.from_hex(largest!.reference.transactionId),
      largest!.reference.index,
    ),
    C.Value.new(big(largest!.lovelace)),
  );
  builder.add_output(
    C.TransactionOutput.new(
      C.Address.from_bech32(wallet.address),
      C.Value.new(big(lovelace)),
    ),
  );
  builder.set_ttl_bignum(big(tip.slot + 1000));
  builder.add_change_if_needed(from);
  const tx = builder.build_tx();
  const id = C.FixedTransaction.new_from_body_bytes(tx.body().to_bytes())
    .transaction_hash()
    .to_hex();
  const signed = signUnsigned(
    { hex: tx.to_hex(), id, fee: 0n, validUntilSlot: 0, validUntilTime: "" },
    vault.witness(fromHex(id)),
  );
  await chain.submit(signed);
  for (let i = 0; i < 60 && (await chain.confirmations(id)) < 1; i++)
    await sleep(500);
};
await fund(100_000_000n);
for (let i = 0; i < 60; i++) {
  const balance = await readBalance({ chain, wallet });
  if (balance.checkpoint.usable && balance.outputs.length > 0) break;
  await sleep(1000);
}

// ------------------------------------------------------------------ what a payment is, by the program and by the script

const destination = vaultAddress;
const amount = 5_000_000n;
const currentKey = { signer: first };
const approver = (asked: { n: number }): Approver => ({
  approve: async (text) => {
    asked.n++;
    return currentKey.signer.sign(text);
  },
});
const payNow = async (): Promise<{
  refusal?: string;
  asked: number;
  id?: string;
}> => {
  await awaitEpochRoom();
  const asked = { n: 0 };
  try {
    const result = await pay(
      {
        chain,
        vault,
        wallet,
        approver: approver(asked),
        report: () => {},
        pollMilliseconds: 500,
        waitLimitMilliseconds: 120_000,
      },
      { to: destination, amount },
    );
    return { asked: asked.n, id: result.transactionId };
  } catch (error) {
    if (error instanceof Refusal)
      return { refusal: error.message, asked: asked.n };
    throw error;
  }
};

/** A payment built without the program's own judgement, with the given attestation (or none), handed to the node: the script decides. */
const handedToNode = async (
  attestation: ChainOutput | undefined,
  /** The instant the payment must be over by for age to be unable to refuse it: the end of the attestation's window. */
  mustEndBy?: number,
): Promise<string> => {
  await awaitEpochRoom();
  const [tip, params, holder, vaultOutputs, walletOutputs] = [
    await chain.tip(),
    await chain.parameters(),
    await checkpointHolder(chain, wallet),
    await chain.outputsAt(vaultAddress),
    await chain.outputsAt(wallet.address),
  ];
  const [spent] = walletOutputs
    .filter(isSpendableAda)
    .sort((a, b) => (a.lovelace > b.lovelace ? -1 : 1));
  const text = signedText({
    spent: spent!.reference,
    paymentAddress: destination,
    paymentLovelace: amount,
    changeLovelace: spent!.lovelace - amount,
  });
  const unsigned = buildPayment(
    {
      wallet,
      chain: params,
      tip,
      vault: { address: vaultAddress, outputs: vaultOutputs },
      checkpoint: holder!,
      ...(attestation ? { attestation } : {}),
    },
    spent!,
    { to: destination, amount },
    currentKey.signer.sign(text),
  );
  let body = unsigned.hex;
  let id = unsigned.id;
  {
    // The program ends the validity inside the attestation's window, and a payment with none or with one that is too old would get a bound
    // the node cannot translate (twenty minutes of a chain whose slots are a tenth of a second) or none that is valid: each is given a
    // bound ten seconds on, which the node accepts, and the script is left to judge the attestation.
    const tx = C.Transaction.from_hex(unsigned.hex);
    const edited = C.TransactionBody.from_bytes(tx.body().to_bytes());
    edited.set_ttl(big(tip.slot + 100));
    body = C.Transaction.new(edited, tx.witness_set()).to_hex();
    id = C.FixedTransaction.new_from_body_bytes(edited.to_bytes())
      .transaction_hash()
      .to_hex();
  }
  const signed = signUnsigned(
    { ...unsigned, hex: body, id },
    vault.witness(fromHex(id)),
  );
  if (mustEndBy !== undefined) {
    // checked after the last wait and the last tip: the validity is ten seconds of chain time, and fifteen cover the build and the submission
    const last = (await chain.tip()).timeMilliseconds + 15_000;
    if (last > mustEndBy)
      return `not isolated: the payment could end at ${last}, after the end of the window ${mustEndBy}, so age could refuse it`;
  }
  try {
    await chain.submit(signed);
    return "accepted";
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
};
/** Wait until a transaction built now, valid for a few hundred slots, ends inside the epoch the chain is in. */
const awaitEpochRoom = async (): Promise<void> => {
  for (let i = 0; i < 400; i++) {
    if ((await chain.tip()).slot % epochLength <= epochLength - 200) return;
    await sleep(500);
  }
};
const refusedByScript = (answer: string): boolean =>
  /ValidationTagMismatch/.test(answer) &&
  /IsValid True/.test(answer) &&
  !/BadTranslation|OutsideValidity/.test(answer);

/** What the program judges an output of the attestation policy by: its facts, and the checkpoint the chain holds now. */
const judged = async (output: ChainOutput) => {
  const found = (
    await findAttestations(
      chain,
      parameters.attestationPolicy,
      registryName(parameters),
      hex(utf8(aid)),
    )
  ).find(
    (f) =>
      f.output.reference.transactionId === output.reference.transactionId &&
      f.output.reference.index === output.reference.index,
  )!;
  const holder = (await checkpointHolder(chain, wallet))!;
  const context = {
    policy: parameters.attestationPolicy,
    registry: registryName(parameters),
    checkpoint: holder.datum!,
  };
  const stated = Number(found.facts.attestedAt);
  return {
    stated,
    /** The verdict at the instant it states, which no age can refuse: only what it names can. */
    byStateAlone: judgeWithin(found, context, windowMinutes * 60_000, stated),
  };
};

const attestationsNow = async (): Promise<ChainOutput[]> =>
  (
    await findAttestations(
      chain,
      parameters.attestationPolicy,
      registryName(parameters),
      hex(utf8(aid)),
    )
  ).map((f) => f.output);

const mint = async (event: typeof icp): Promise<ChainOutput> => {
  const before = (await attestationsNow()).map(
    (o) => `${o.reference.transactionId}#${o.reference.index}`,
  );
  const now = Date.now();
  writeFileSync(
    join(work, "replies.cesr"),
    Buffer.concat(
      witnesses.map((witness) =>
        reply({
          witness,
          aid,
          event,
          witnesses,
          answeredMs: now - 1000,
          firstSeenMs: now - 6000,
        }),
      ),
    ),
  );
  ckeri([
    "attestation",
    "mint",
    ...chainArgs,
    "--state-token",
    stateToken,
    ...signer,
    "--aid",
    aid,
    "--replies",
    join(work, "replies.cesr"),
    "--attestation-reference",
    join(work, "attestation-reference.json"),
  ]);
  const minted = (await attestationsNow()).find(
    (o) =>
      !before.includes(`${o.reference.transactionId}#${o.reference.index}`),
  );
  if (!minted) throw new Error("the attestation was minted and is not found");
  return minted;
};

const readsAttestation = (id: string, attestation: ChainOutput) => {
  // the payment that was handed to the provider names the attestation among its reference inputs and spends none of the policy's tokens
  const body = C.Transaction.from_hex(submitted.get(id)!).body();
  const of = (list: C.TransactionInputs | undefined): string[] =>
    Array.from({ length: list?.len() ?? 0 }, (_, i) => {
      const input = list!.get(i);
      return `${input.transaction_id().to_hex()}#${input.index()}`;
    });
  const wanted = `${attestation.reference.transactionId}#${attestation.reference.index}`;
  return {
    read: of(body.reference_inputs()).includes(wanted),
    spent: of(body.inputs()).includes(wanted),
    burnt: body.mint() !== undefined,
  };
};

// ------------------------------------------------------------------ the legs

{
  // no attestation has been minted for this identifier
  const refused = await payNow();
  check(
    refused.refusal !== undefined &&
      /no attestation/.test(refused.refusal) &&
      /ckeri attestation mint/.test(refused.refusal) &&
      refused.asked === 0,
    "none: the program refuses before the wallet app is asked, naming the minting command",
    refused.refusal ?? "it paid",
  );
  const answer = await handedToNode(undefined);
  check(
    refusedByScript(answer),
    "none: the node refuses a payment with no attestation, and the script says so",
    answer,
  );
}

const att1 = await mint(icp);
{
  const control = await handedToNode(att1);
  check(
    control === "accepted",
    "control: the same payment with the fresh attestation is taken by the node",
    control,
  );
  for (let i = 0; i < 60; i++) {
    await sleep(500);
    if ((await chain.outputsAt(wallet.address)).length === 1) break;
  }
  const paid = await payNow();
  check(
    paid.id !== undefined && paid.asked === 1,
    "accepted: the program pays with the fresh attestation",
    paid.refusal ?? "",
  );
  if (paid.id) {
    const r = readsAttestation(paid.id, att1);
    check(
      r.read && !r.spent && !r.burnt,
      "accepted: the payment reads the attestation and does not spend it",
      JSON.stringify(r),
    );
  }
}

ckeri([
  "registry",
  "advance",
  ...chainArgs,
  "--state-token",
  stateToken,
  ...signer,
  "--aid",
  aid,
  "--rotation-export",
  join(work, "rotation.cesr"),
]);
currentKey.signer = second;
{
  const refused = await payNow();
  check(
    refused.refusal !== undefined &&
      /another state/.test(refused.refusal) &&
      refused.asked === 0,
    "another state: the program refuses before the wallet app is asked, saying the attestation names another state",
    refused.refusal ?? "it paid",
  );
  // the script must be able to refuse this payment for the state alone: the attestation is inside its window for the whole validity
  const old = await judged(att1);
  check(
    old.byStateAlone === "notCheckpointState" &&
      (await chain.tip()).timeMilliseconds + 30_000 <=
        old.stated + windowMinutes * 60_000,
    "another state: the attestation names the state before the advance and is young enough that its age cannot be what refuses it",
    JSON.stringify(old),
  );
  const answer = await handedToNode(att1, old.stated + windowMinutes * 60_000);
  check(
    refusedByScript(answer),
    "another state: the node refuses a payment with the attestation of the state before the advance, and the script says so",
    answer,
  );
}

const att2 = await mint(rot);
{
  const paid = await payNow();
  check(
    paid.id !== undefined,
    "control: after the advance a fresh attestation of the new state lets the payment through",
    paid.refusal ?? "",
  );
}
check(
  (await judged(att2)).byStateAlone === "accepted",
  "too old: the attestation names the checkpoint's current state, so only its age can refuse it",
);
{
  const stated = Number(
    (
      await findAttestations(
        chain,
        parameters.attestationPolicy,
        registryName(parameters),
        hex(utf8(aid)),
      )
    ).find(
      (f) =>
        f.output.reference.transactionId === att2.reference.transactionId &&
        f.output.reference.index === att2.reference.index,
    )!.facts.attestedAt,
  );
  const waitMs =
    stated +
    windowMinutes * 60_000 +
    5_000 -
    (await chain.tip()).timeMilliseconds;
  console.log(
    `waiting ${Math.max(0, Math.round(waitMs / 1000))} seconds for the attestation to pass the window`,
  );
  while (
    (await chain.tip()).timeMilliseconds <
    stated + windowMinutes * 60_000 + 5_000
  )
    await sleep(2000);
  const refused = await payNow();
  check(
    refused.refusal !== undefined &&
      new RegExp(`window is ${windowMinutes} minutes`).test(refused.refusal) &&
      /minutes old/.test(refused.refusal) &&
      /ckeri attestation mint/.test(refused.refusal) &&
      refused.asked === 0,
    "too old: the program refuses before the wallet app is asked, naming the age, the window and the minting command",
    refused.refusal ?? "it paid",
  );
  const answer = await handedToNode(att2);
  check(
    refusedByScript(answer),
    "too old: the node refuses a payment whose attestation is past its window, and the script says so",
    answer,
  );
}

console.log(failures === 0 ? "the journey held" : `${failures} failure(s)`);
process.exit(failures === 0 ? 0 : 1);
