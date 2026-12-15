/**
 * What the documentation says was done on preprod, read against what the chain returned for it. The record names each transaction by
 * its role; the answers are Koios's `tx_info` for each, saved as the provider gave them. Every id is judged for the role the page gives
 * it, from the transaction's own body: a payment spends from the wallet script with the signed-spend redeemer, reads an attestation of
 * the wallet's policy as a reference input and ends inside that attestation's window, the window being the one in the wallet's
 * parameters; every other role is the kind of transaction it is said to be. The program's own print is never the evidence.
 */

import type { WalletParameters } from "../../src/layouts/wallet-address.js";

/** One transaction of the run; `subject` names which of the registry's scripts a publication is of. */
export type Listed = {
  role: string;
  id: string;
  what: string;
  subject?: string;
};

export type PreprodRecord = {
  identity: { kind: string; identifier: string };
  /** The registry's state token and the hash of each script the deployment publishes, by name, as the deployment's own record gives them. */
  registry: { stateToken: string; scripts: Record<string, string> };
  wallet: { address: string; parameters: WalletParameters };
  transactions: Listed[];
};

type Asset = { policy_id: string; asset_name: string; quantity?: string };

type Reference = {
  tx_hash: string;
  tx_index: number;
  payment_addr?: { bech32?: string } | string | null;
  asset_list?: Asset[] | null;
  inline_datum?: { value?: unknown } | null;
  reference_script?: { hash?: string } | null;
};

type Contract = {
  script_hash: string | null;
  valid_contract: boolean;
  input?: {
    redeemer?: {
      purpose?: string;
      datum?: {
        value?: { constructor?: number; fields?: { bytes?: string }[] };
      };
    };
  };
};

export type TxInfo = {
  tx_hash: string;
  block_height: number | null;
  absolute_slot: number;
  tx_timestamp: number;
  invalid_after: number | string | null;
  fee: string;
  inputs: Reference[];
  reference_inputs: Reference[];
  outputs: Reference[];
  assets_minted?: Asset[] | null;
  plutus_contracts?: Contract[] | null;
};

export type ChainAnswers = Record<string, TxInfo>;

/** What the wallet's parameters derive, computed by the program's own layout code: the address, its script hash, the checkpoint's asset. */
export type Derived = {
  address: string;
  scriptHash: string;
  representative: { policy: string; name: string };
};

/** The roles of a run in the order the run made them, each with the kind of transaction it is. */
export const roles = [
  "registry-script-published",
  "registry-created",
  "registration-prepared",
  "registration-booked",
  "registration-folded",
  "attestation-policy-published",
  "wallet-funded",
  "attestation-minted",
  "merge",
  "payment",
] as const;
export type Role = (typeof roles)[number];

/** The roles a run must show: a merge happens only when the wallet holds several outputs. */
export const requiredRoles: readonly Role[] = roles.filter(
  (r) => r !== "merge",
);

const hex64 = /^[0-9a-f]{64}$/;
const cell = (r: Reference): string => `${r.tx_hash}#${r.tx_index}`;
const addressOf = (r: Reference): string | undefined =>
  typeof r.payment_addr === "string"
    ? r.payment_addr
    : (r.payment_addr?.bech32 ?? undefined);
const holds = (r: Reference, policy: string, name?: string): boolean =>
  r.asset_list?.some(
    (a) =>
      a.policy_id === policy && (name === undefined || a.asset_name === name),
  ) ?? false;
const mintedOf = (tx: TxInfo, policy: string, name?: string): bigint =>
  (tx.assets_minted ?? [])
    .filter(
      (a) =>
        a.policy_id === policy && (name === undefined || a.asset_name === name),
    )
    .reduce((sum, a) => sum + BigInt(a.quantity ?? "0"), 0n);
const mintsPolicy = (tx: TxInfo, policy: string): boolean =>
  (tx.assets_minted ?? []).some((a) => a.policy_id === policy);

/** The instant, in milliseconds, the datum of an attestation output states: the ninth field of its facts record. */
const statedMilliseconds = (r: Reference): number | undefined => {
  const value = r.inline_datum?.value as
    | { fields?: { int?: number | string }[] }
    | undefined;
  const stated = value?.fields?.[8]?.int;
  return stated === undefined ? undefined : Number(stated);
};

export const marker =
  "<!-- the list below is written from docs/evidence/preprod-spend.json by the run's tool; edit the record, not the list -->";

const link = (id: string): string =>
  `[${id.slice(0, 8)}…](https://preprod.cexplorer.io/tx/${id})`;

/** The lines the guide shows for a record: what each transaction was, its id and the fee the chain reports for it. */
export const render = (record: PreprodRecord, chain: ChainAnswers): string[] =>
  record.transactions.map((t) => {
    const fee = chain[t.id]?.fee;
    return `- ${t.what}: ${link(t.id)}${fee === undefined ? "" : `, fee ${Number(fee).toLocaleString("en-US")} lovelace`}`;
  });

/** The list that follows the marker in a page, up to the first line that is not a list item. */
export const listedIn = (page: string): string[] | undefined => {
  const at = page.indexOf(marker);
  if (at < 0) return undefined;
  const lines = page.slice(at + marker.length).split("\n");
  const first = lines.findIndex((line) => line.trim() !== "");
  const list: string[] = [];
  for (const line of first < 0 ? [] : lines.slice(first)) {
    if (!line.startsWith("- ")) break;
    list.push(line);
  }
  return list;
};

type Context = { record: PreprodRecord; derived: Derived };

/** Why a transaction is not the kind its role says, or nothing when it is. */
const kindProblem = (
  role: Role,
  tx: TxInfo,
  c: Context,
  subject?: string,
): string | undefined => {
  const p = c.record.wallet.parameters;
  const [statePolicy = "", stateName = ""] =
    c.record.registry.stateToken.split(".");
  const atWallet = (r: Reference) => addressOf(r) === c.derived.address;
  const scripts = c.record.registry.scripts ?? {};
  const hashProof = scripts.hash_proof ?? "";
  const bookingAttestation = scripts.booking_attestation ?? "";
  const walletScripts = (tx.plutus_contracts ?? []).filter(
    (s) => s.script_hash === c.derived.scriptHash,
  );
  const form = (s: Contract | undefined) =>
    s?.input?.redeemer?.datum?.value?.constructor;
  switch (role) {
    case "registry-script-published": {
      const wanted =
        subject === undefined
          ? undefined
          : (c.record.registry.scripts ?? {})[subject];
      return wanted !== undefined &&
        tx.outputs.some((o) => o.reference_script?.hash === wanted)
        ? undefined
        : `holds no reference script of ${subject ?? "an unnamed script"}`;
    }
    case "registry-created":
      return mintedOf(tx, statePolicy, stateName) > 0n
        ? undefined
        : "mints no state token of the registry";
    case "registration-prepared":
      return mintedOf(tx, hashProof) > 0n &&
        !mintsPolicy(tx, p.applicationPolicy) &&
        !mintsPolicy(tx, statePolicy)
        ? undefined
        : "mints no hash proof, or mints more than that";
    case "registration-booked":
      return mintedOf(tx, p.applicationPolicy) > 0n &&
        mintedOf(tx, bookingAttestation) > 0n &&
        mintedOf(tx, hashProof) < 0n &&
        !mintsPolicy(tx, statePolicy)
        ? undefined
        : "does not mint the application and booking attestation units while burning the hash proof";
    case "registration-folded":
      return mintedOf(tx, statePolicy) > 0n &&
        mintedOf(tx, p.applicationPolicy) < 0n &&
        tx.outputs.some((o) =>
          holds(
            o,
            c.derived.representative.policy,
            c.derived.representative.name,
          ),
        )
        ? undefined
        : "creates no output holding the identity's representative asset";
    case "attestation-policy-published":
      return tx.outputs.some(
        (o) => o.reference_script?.hash === p.attestationPolicy,
      )
        ? undefined
        : "holds no reference script of the attestation policy";
    case "wallet-funded":
      return tx.outputs.some(atWallet) && !tx.inputs.some(atWallet)
        ? undefined
        : "does not send to the wallet's address from elsewhere";
    case "attestation-minted":
      return mintedOf(tx, p.attestationPolicy) > 0n &&
        tx.outputs.some((o) => holds(o, p.attestationPolicy))
        ? undefined
        : "mints no token of the attestation policy into an output";
    case "merge":
      return tx.inputs.filter(atWallet).length >= 2 &&
        walletScripts.length >= 1 &&
        walletScripts.every((s) => s.valid_contract && form(s) === 1) &&
        tx.outputs.filter(atWallet).length === 1
        ? undefined
        : "is not a merge of several wallet outputs into one under the merge redeemer";
    case "payment": {
      const spends = walletScripts.filter(
        (s) => s.valid_contract && s.input?.redeemer?.purpose === "spend",
      );
      const signature =
        spends[0]?.input?.redeemer?.datum?.value?.fields?.[0]?.bytes;
      return spends.length === 1 &&
        form(spends[0]) === 0 &&
        /^[0-9a-f]{128}$/.test(signature ?? "") &&
        tx.inputs.filter(atWallet).length === 1
        ? undefined
        : "does not spend one output of the wallet script under the signed-spend redeemer with a 64-byte signature";
    }
  }
};

/** Everything that is wrong with a record, each as one sentence; none when the record, the chain's answers and the page agree. */
export const problems = (
  record: PreprodRecord,
  chain: ChainAnswers,
  page: string,
  derived: Derived,
): string[] => {
  const found: string[] = [];
  const parameters = record.wallet.parameters;
  const c: Context = { record, derived };
  if (record.identity.kind !== "scripted")
    found.push("the record does not say the identity is scripted");
  if (record.wallet.address !== derived.address)
    found.push(
      "the wallet address of the record is not the one its parameters derive",
    );
  const window = parameters.attestationWindowMinutes;
  if (!Number.isInteger(window) || window <= 0)
    found.push(
      `the attestation window ${String(window)} of the parameters is not a positive number of minutes`,
    );

  // the scripts a deployment publishes are each named once, with the hash the deployment says, and three of them are also the wallet's own parameters
  const scripts = record.registry.scripts ?? {};
  if (Object.keys(scripts).length === 0)
    found.push("the record names no script of the registry");
  if (new Set(Object.values(scripts)).size !== Object.keys(scripts).length)
    found.push("two scripts of the registry have one hash");
  for (const [name, hash] of [
    ["application", parameters.applicationPolicy],
    ["state", parameters.statePolicy],
    ["checkpoint_validator", parameters.checkpointCredential],
  ] as const)
    if (scripts[name] !== hash)
      found.push(
        `the ${name} script of the registry is not the one the wallet's parameters name`,
      );
  const published = record.transactions
    .filter((t) => t.role === "registry-script-published")
    .map((t) => t.subject);
  for (const name of Object.keys(scripts))
    if (published.filter((p) => p === name).length !== 1)
      found.push(
        `the script ${name} is not published by exactly one listed transaction`,
      );

  const ids = record.transactions.map((t) => t.id);
  for (const t of record.transactions) {
    if (!hex64.test(t.id))
      found.push(`${t.role}: ${t.id} is not a transaction id`);
    const answer = chain[t.id];
    if (!answer) {
      found.push(`${t.role}: the chain has no answer for ${t.id}`);
      continue;
    }
    if (answer.tx_hash !== t.id)
      found.push(`${t.role}: the answer is for ${answer.tx_hash}`);
    if (!Number.isInteger(answer.block_height))
      found.push(`${t.role}: ${t.id} is not in a block`);
    if (!(roles as readonly string[]).includes(t.role))
      found.push(`${t.id}: ${t.role} is not a role of a run`);
    else {
      const why = kindProblem(t.role as Role, answer, c, t.subject);
      if (why) found.push(`${t.role}: ${t.id} ${why}`);
    }
  }
  if (new Set(ids).size !== ids.length)
    found.push("a transaction is listed twice");
  for (const role of requiredRoles)
    if (!record.transactions.some((t) => t.role === role))
      found.push(`no transaction of the role ${role}`);
  for (const id of Object.keys(chain))
    if (!ids.includes(id))
      found.push(
        `the chain has an answer for ${id}, which the record does not list`,
      );

  const payments = record.transactions.filter((t) => t.role === "payment");
  const mints = record.transactions.filter(
    (t) => t.role === "attestation-minted",
  );
  if (payments.length !== 1)
    found.push(`${payments.length} payments, one is wanted`);
  const payment = payments[0] ? chain[payments[0].id] : undefined;
  if (payment) {
    const policy = parameters.attestationPolicy;
    const read = payment.reference_inputs.filter((r) => holds(r, policy));
    if (read.length !== 1)
      found.push(
        `the payment reads ${read.length} attestations of the policy as reference inputs, one is wanted`,
      );
    const attestation = read[0];
    if (
      payment.reference_inputs.filter((r) =>
        holds(r, derived.representative.policy, derived.representative.name),
      ).length !== 1
    )
      found.push(
        "the payment does not read the identity's checkpoint as one reference input",
      );
    if (attestation) {
      if (payment.inputs.some((i) => cell(i) === cell(attestation)))
        found.push("the payment spends the attestation it reads");
      if (payment.inputs.some((i) => holds(i, policy)))
        found.push("the payment spends a token of the attestation policy");
      const minted = mints.find((m) => m.id === attestation.tx_hash);
      if (!minted)
        found.push(
          `the attestation the payment reads was created by ${attestation.tx_hash}, which is not a listed attestation mint`,
        );
      const stated = statedMilliseconds(attestation);
      if (stated === undefined || !Number.isFinite(stated))
        found.push("the attestation output carries no readable stated instant");
      else if (
        payment.invalid_after === null ||
        payment.invalid_after === undefined
      )
        found.push("the payment has no upper bound");
      else if (Number.isInteger(window) && window > 0) {
        const ends =
          (payment.tx_timestamp +
            (Number(payment.invalid_after) - payment.absolute_slot)) *
          1000;
        const limit = stated + window * 60_000;
        if (!(ends <= limit))
          found.push(
            `the payment is valid until ${ends}, after the end ${limit} of the attestation's window`,
          );
        if (ends <= stated)
          found.push("the payment ends before the attestation states");
      }
    }
    if (payment.assets_minted?.some((a) => a.policy_id === policy))
      found.push(
        "the payment mints or burns a token of the attestation policy",
      );
  }

  const shown = listedIn(page);
  if (shown === undefined)
    found.push("the guide has no list written from the record");
  else if (shown.join("\n") !== render(record, chain).join("\n"))
    found.push("the list in the guide is not the one the record gives");
  if (!/scripted/.test(page))
    found.push("the guide does not say the identity is scripted");
  return found;
};
