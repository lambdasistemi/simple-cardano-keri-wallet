import { createPublicKey, verify } from "node:crypto";
import * as C from "@emurgo/cardano-serialization-lib-nodejs";
import type { Chain, ChainOutput, Evaluation } from "./chain/chain.js";
import {
  chooseAttestation,
  findAttestations,
  refusalLines,
  type Chosen,
  type Refused,
} from "./attestation.js";
import { checkpointHolder } from "./balance.js";
import {
  describeCheckpoint,
  judgeCheckpoint,
  registryName,
} from "./checkpoint.js";
import { bech32Decode } from "./layouts/bech32.js";
import { decodeKey } from "./layouts/cesr.js";
import { concat, fromHex, hex, utf8 } from "./layouts/bytes.js";
import { signedText } from "./layouts/signed-text.js";
import { Refusal } from "./refusal.js";
import {
  buildMerge,
  buildPayment,
  minimumLovelace,
  isPlainAda,
  isSpendableAda,
  signUnsigned,
  type Budget,
  type Facts,
  type Unsigned,
  type WalletContext,
} from "./transactions.js";
import type { Vault } from "./vault.js";

/** The wallet app that signs: it is shown the text and answers with the 64 bytes of the Ed25519 signature. */
export type Approver = { approve(text: Uint8Array): Promise<Uint8Array> };

export type PayDeps = {
  chain: Chain;
  vault: Vault;
  wallet: WalletContext;
  approver: Approver;
  /** One line for the person at the terminal. */
  report: (line: string) => void;
  /** How long to wait between two looks at the chain while a transaction confirms. */
  pollMilliseconds?: number;
  /** Where a transaction can be looked up by its id, for the sentence that says its outcome is unknown. */
  explorer?: (id: string) => string;
  /** How long to wait for a transaction to confirm before saying so; half an hour unless a test shortens it. */
  waitLimitMilliseconds?: number;
  /** The transaction builders; the program's own unless a test watches what is built and when. */
  builders?: {
    buildMerge: typeof buildMerge;
    buildPayment: typeof buildPayment;
  };
};

export type PayResult = { transactionId: string; merges: string[] };

/** At most this many outputs are folded by one merge: the published cost of a merge is measured up to ten. */
const mergeWidth = 10;
/** The margin over the evaluated budget that the declared budget carries. */
const margin = (n: bigint): bigint => (n * 105n) / 100n;
const defaultWaitLimitMilliseconds = 30 * 60 * 1000;

const checkDestination = (wallet: WalletContext, to: string): void => {
  let address: C.Address;
  try {
    address = C.Address.from_bech32(to);
  } catch {
    throw new Refusal(`the destination ${to} is not a bech32 Cardano address`);
  }
  if (address.network_id() !== wallet.parameters.network)
    throw new Refusal(
      `the destination is on another network than the wallet's (${wallet.parameters.network === 0 ? "a test network" : "mainnet"})`,
    );
  const type = bech32Decode(to).bytes[0]! >>> 4;
  if (type === 4 || type === 5)
    throw new Refusal(
      "the destination has a pointer stake part, which the wallet's script cannot write into the signed text, so it cannot be paid: use a base or enterprise address",
    );
  try {
    signedText({
      spent: { transactionId: "0".repeat(64), index: 0 },
      paymentAddress: to,
      paymentLovelace: 1n,
    });
  } catch (error) {
    throw new Refusal(
      `the destination cannot be paid: ${(error as Error).message}`,
    );
  }
};

const sorted = (outputs: ChainOutput[]): ChainOutput[] =>
  [...outputs].sort((a, b) =>
    a.lovelace === b.lovelace ? 0 : a.lovelace > b.lovelace ? -1 : 1,
  );

const insufficient = <T>(build: () => T): T => {
  try {
    return build();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/insufficient|not enough|balance/i.test(message))
      throw new Refusal(
        "the vault's ADA cannot cover the fee and the collateral: send more ADA to the vault's address",
      );
    throw error;
  }
};

/** What the program has handed to the provider, and how far each transaction is known to have got. */
type Sent = {
  id: string;
  kind: "merge" | "payment";
  state: "attempted" | "submitted" | "confirmed";
  /** After this slot (at this time) the transaction can no longer be included. */
  validUntil: { slot: number; time: string };
};

/**
 * What is known of one transaction. Nothing is called submitted before the provider's reply has been checked against the id the
 * program computed: until then, and after any failure past the hand-over, the outcome is unknown and the person is told where to look.
 */
const sentence = (s: Sent, explorer?: (id: string) => string): string => {
  const look = explorer ? ` at ${explorer(s.id)}` : "";
  const until = `slot ${s.validUntil.slot} (${s.validUntil.time})`;
  const clearance = `check it${look}; approve again only after that time, once it shows no such transaction`;
  if (s.state === "attempted")
    return `the outcome of the ${s.kind} ${s.id} is unknown: it can still land until ${until}; ${clearance}`;
  if (s.kind === "merge")
    return s.state === "confirmed"
      ? `the merge ${s.id} was confirmed`
      : `the merge ${s.id} was submitted and is not yet known to be confirmed: it can still land until ${until}; ${clearance}`;
  return `the payment ${s.id} was submitted and may still confirm until ${until}: ${clearance}`;
};

/** A refusal, followed by exactly what already happened: each transaction's id and how far it is known to have got. */
const withWhatHappened = (
  message: string,
  sent: Sent[],
  explorer?: (id: string) => string,
): string =>
  [
    message,
    ...sent.map((s) => sentence(s, explorer)),
    ...(sent.some((s) => s.kind === "payment")
      ? []
      : ["no payment was submitted"]),
  ].join("; ");

export const pay = async (
  deps: PayDeps,
  request: { to: string; amount: bigint },
): Promise<PayResult> => {
  const sent: Sent[] = [];
  try {
    return await run(deps, request, sent);
  } catch (error) {
    // a failure of the transport past the hand-over is as much a refusal to go on as any other: it ends the same way
    if (sent.length > 0 && error instanceof Error)
      throw new Refusal(
        withWhatHappened(
          error instanceof Refusal
            ? error.message
            : error.message.split("\n")[0]!,
          sent,
          deps.explorer,
        ),
      );
    throw error;
  }
};

const run = async (
  deps: PayDeps,
  request: { to: string; amount: bigint },
  sent: Sent[],
): Promise<PayResult> => {
  const { chain, vault, wallet, approver, report } = deps;
  const builders = deps.builders ?? { buildMerge, buildPayment };
  const poll = deps.pollMilliseconds ?? 10_000;
  const parameters = wallet.parameters;
  const vaultAddress = vault.address(parameters.network);
  const sleep = (ms: number) =>
    new Promise<void>((done) => setTimeout(done, ms));

  /** Everything a transaction is built from, read fresh. */
  const gather = async (): Promise<{
    facts: Facts;
    usable: ReturnType<typeof judgeCheckpoint>;
    /** The attestation a payment would read now, or why there is none. */
    attestation: Chosen | Refused;
  }> => {
    const [params, tip, holder, vaultOutputs] = [
      await chain.parameters(),
      await chain.tip(),
      await checkpointHolder(chain, wallet),
      await chain.outputsAt(vaultAddress),
    ];
    const usable = judgeCheckpoint(holder, parameters, tip.timeMilliseconds);
    const registry = registryName(parameters);
    const attestation: Chosen | Refused =
      holder?.datum === undefined
        ? { kind: "refused", reasons: [{ kind: "none" }] }
        : chooseAttestation(
            await findAttestations(
              chain,
              parameters.attestationPolicy,
              registry,
              hex(utf8(parameters.identifier)),
            ),
            {
              policy: parameters.attestationPolicy,
              registry,
              checkpoint: holder.datum,
            },
            parameters.attestationWindowMinutes,
            tip.timeMilliseconds,
          );
    return {
      usable,
      attestation,
      facts: {
        wallet,
        chain: params,
        tip,
        vault: { address: vaultAddress, outputs: vaultOutputs },
        checkpoint: holder as ChainOutput,
        ...(attestation.kind === "chosen"
          ? { attestation: attestation.found.output }
          : {}),
      },
    };
  };

  /** No attestation lets a payment through: one line per reason, each saying what to do. */
  const noAttestation = (refused: Refused): Refusal =>
    new Refusal(
      refusalLines(refused, parameters.attestationWindowMinutes).join("\n"),
    );

  const evaluated = async (
    build: (budget?: Budget) => Unsigned,
    what: string,
  ): Promise<Unsigned> => {
    const first = insufficient(() => build());
    const evaluation: Evaluation = await chain.evaluate(first.hex);
    if (!evaluation.ok)
      throw new Refusal(`the script refuses the ${what}: ${evaluation.reason}`);
    const memory = evaluation.budgets.reduce(
      (n, b) => (b.memory > n ? b.memory : n),
      0n,
    );
    const steps = evaluation.budgets.reduce(
      (n, b) => (b.steps > n ? b.steps : n),
      0n,
    );
    return insufficient(() =>
      build({ memory: margin(memory), steps: margin(steps) }),
    );
  };

  const confirm = async (
    id: string,
    wanted: (outputs: ChainOutput[]) => boolean,
  ): Promise<void> => {
    const until =
      Date.now() + (deps.waitLimitMilliseconds ?? defaultWaitLimitMilliseconds);
    while (
      (await chain.confirmations(id)) < 1 ||
      !wanted(await chain.outputsAt(wallet.address))
    ) {
      if (Date.now() > until)
        throw new Refusal(
          `the transaction ${id} is not confirmed within the time given`,
        );
      await sleep(poll);
    }
  };

  const submit = async (
    unsigned: Unsigned,
    kind: Sent["kind"],
  ): Promise<string> => {
    const signed = signUnsigned(unsigned, vault.witness(fromHex(unsigned.id)));
    const record: Sent = {
      id: unsigned.id,
      kind,
      state: "attempted",
      validUntil: {
        slot: unsigned.validUntilSlot,
        time: unsigned.validUntilTime,
      },
    };
    sent.push(record);
    report(
      `submitting ${unsigned.id}${deps.explorer ? ` (${deps.explorer(unsigned.id)})` : ""}, valid until slot ${unsigned.validUntilSlot} (${unsigned.validUntilTime})`,
    );
    const id = await chain.submit(signed);
    if (id !== unsigned.id)
      throw new Refusal(
        `the provider's reply names transaction ${id}, not the one built`,
      );
    record.state = "submitted";
    return id;
  };

  // ---------------------------------------------------------------- plan everything that can be refused before anything is sent

  checkDestination(wallet, request.to);
  if (request.amount <= 0n)
    throw new Refusal("the amount must be more than zero lovelace");
  const start = await gather();
  if (!start.usable.usable)
    throw new Refusal(
      `the identity's checkpoint does not allow a payment: ${describeCheckpoint(start.usable)}`,
    );
  if (start.attestation.kind === "refused")
    throw noAttestation(start.attestation);
  if (!start.facts.vault.outputs.some(isPlainAda))
    throw new Refusal(
      `the vault holds no plain ADA output to pay the fee: send ADA to ${vaultAddress}`,
    );
  const minimumPayment = minimumLovelace(start.facts.chain, {
    address: request.to,
    assets: [],
  });
  if (request.amount < minimumPayment)
    throw new Refusal(
      `the payment of ${request.amount} lovelace is below the minimum of ${minimumPayment} lovelace an output must hold`,
    );
  const minimumChange = minimumLovelace(start.facts.chain, {
    address: wallet.address,
    assets: [],
  });
  /** What one output of this many lovelace can pay: the whole of it, or less with a change the ledger accepts. */
  const checkCovers = (held: bigint, where: string): void => {
    if (request.amount > held)
      throw new Refusal(
        `the wallet can pay at most ${held} lovelace ${where}: only outputs without tokens or a datum hash are spent, and they hold ${held}`,
      );
    const rest = held - request.amount;
    if (rest !== 0n && rest < minimumChange)
      throw new Refusal(
        `the change of ${rest} lovelace would be below the minimum of ${minimumChange} an output must hold: pay exactly ${held} or at most ${held - minimumChange} lovelace (${where})`,
      );
  };
  const spendable = async (): Promise<ChainOutput[]> =>
    (await chain.outputsAt(wallet.address)).filter(isSpendableAda);
  const adaOnly = await spendable();
  checkCovers(
    adaOnly.reduce((n, o) => n + o.lovelace, 0n),
    "now",
  );

  // ---------------------------------------------------------------- fold the ADA-only outputs into one, then sign

  const merges: string[] = [];
  for (let current = adaOnly; current.length > 1; ) {
    const batch = sorted(current).slice(0, mergeWidth);
    const { facts } = await gather();
    const unsigned = await evaluated(
      (budget) => builders.buildMerge(facts, batch, budget),
      "merge",
    );
    report(`merging ${batch.length} outputs of the wallet into one`);
    const id = await submit(unsigned, "merge");
    merges.push(id);
    report(`merge transaction ${id} submitted; waiting for it to confirm`);
    await confirm(id, (outputs) =>
      outputs.some((o) => o.reference.transactionId === id),
    );
    sent.find((x) => x.id === id)!.state = "confirmed";
    current = await spendable();
  }

  {
    const [spent] = sorted(await spendable());
    if (spent === undefined)
      throw new Refusal(
        "the wallet holds no output it can spend after the merge",
      );
    checkCovers(spent.lovelace, "after the merge");
    // a merge takes several slots to confirm: the attestation read before it may have gone out of its window by the time the person is asked
    const settled = await gather();
    if (settled.attestation.kind === "refused")
      throw noAttestation(settled.attestation);
    const text = signedText({
      spent: spent.reference,
      paymentAddress: request.to,
      paymentLovelace: request.amount,
      ...(spent.lovelace > request.amount
        ? { changeLovelace: spent.lovelace - request.amount }
        : {}),
    });
    report(
      `asking the wallet app to sign: ${Buffer.from(text).toString("utf8")}`,
    );
    const signature = await approver.approve(text);

    // ---------------------------------------------------------------- the signature is checked before anything is built

    const now = await gather();
    if (!now.usable.usable)
      throw new Refusal(
        `the identity's checkpoint no longer allows a payment: ${describeCheckpoint(now.usable)}`,
      );
    if (signature.length !== 64)
      throw new Refusal(
        `the wallet app's answer is ${signature.length} bytes, not the 64 bytes of an Ed25519 signature`,
      );
    const key = decodeKey(now.usable.key);
    const verifies = verify(
      null,
      text,
      createPublicKey({
        key: Buffer.from(concat(fromHex("302a300506032b6570032100"), key)),
        format: "der",
        type: "spki",
      }),
      signature,
    );
    if (!verifies)
      throw new Refusal(
        `the signature does not verify under the identity's current key ${now.usable.key.slice(0, 8)}… held by its checkpoint: the wallet app signed with another key or another identity; no payment was built or sent`,
      );
    // the attestation read before the person was asked may have aged out, or the checkpoint may have advanced, while they signed
    if (now.attestation.kind === "refused")
      throw noAttestation(now.attestation);

    const unsigned = await evaluated(
      (budget) =>
        builders.buildPayment(
          now.facts,
          spent,
          { to: request.to, amount: request.amount },
          signature,
          budget,
        ),
      "payment",
    );
    const transactionId = await submit(unsigned, "payment");
    report(
      `payment transaction ${transactionId} submitted; waiting for it to confirm`,
    );
    await confirm(transactionId, () => true);
    sent.find((x) => x.id === transactionId)!.state = "confirmed";
    return { transactionId, merges };
  }
};
