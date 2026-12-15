import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { registryName, representativeAsset } from "../src/checkpoint.js";
import { walletAddress as derive } from "../src/layouts/wallet-address.js";
import type { WalletParameters } from "../src/layouts/wallet-address.js";
import {
  marker,
  problems,
  render,
  requiredRoles,
  roles,
  type ChainAnswers,
  type Derived,
  type PreprodRecord,
  type Role,
  type TxInfo,
} from "./support/preprod-record.js";
import { blueprintCode, parameters } from "./support/world.js";

const root = new URL("../../../", import.meta.url);
const read = (path: string): string =>
  readFileSync(new URL(path, root), "utf8");

const derivedOf = (p: WalletParameters): Derived => {
  const { address, scriptHash } = derive(blueprintCode(), p);
  return { address, scriptHash, representative: representativeAsset(p) };
};

/** The scripts a deployment publishes, as its own record names them. */
const scriptNames = [
  "booking_attestation",
  "application",
  "state",
  "hash_proof",
  "chunk_certificate",
  "fact_policy",
  "change_policy",
  "checkpoint_validator",
] as const;

const idOf = (n: number): string => n.toString(16).padStart(64, "0");
const stated = 1_800_000_000_000;
const elsewhere = "addr_test1vzelsewhere";

type Run = {
  record: PreprodRecord;
  chain: ChainAnswers;
  derived: Derived;
};

/** A run as the chain would hold it: one transaction of each role, each shaped as its kind is, the payment reading the mint's attestation. */
const run = (): Run => {
  const derived = derivedOf(parameters);
  const window = parameters.attestationWindowMinutes;
  const scripts: Record<string, string> = Object.fromEntries(
    scriptNames.map((name, n) => [
      name,
      n.toString(16).padStart(2, "0").repeat(28),
    ]),
  );
  scripts.application = parameters.applicationPolicy;
  scripts.state = parameters.statePolicy;
  scripts.checkpoint_validator = parameters.checkpointCredential;
  const record: PreprodRecord = {
    identity: { kind: "scripted", identifier: parameters.identifier },
    registry: {
      stateToken: `${parameters.statePolicy}.${registryName(parameters)}`,
      scripts,
    },
    wallet: { address: derived.address, parameters },
    transactions: roles.flatMap((role): PreprodRecord["transactions"] =>
      role === "registry-script-published"
        ? scriptNames.map((subject) => ({
            role,
            subject,
            id: "",
            what: `what the publication of ${subject} was`,
          }))
        : [{ role, id: "", what: `what ${role} was` }],
    ),
  };
  record.transactions.forEach((t, n) => {
    t.id = idOf(n + 1);
  });
  const idFor = (role: Role): string =>
    record.transactions.find((t) => t.role === role)!.id;
  const token = (policy: string, name = "bb", quantity = "1") => ({
    policy_id: policy,
    asset_name: name,
    quantity,
  });
  const contract = (form: number) => ({
    script_hash: derived.scriptHash,
    valid_contract: true,
    input: {
      redeemer: {
        purpose: "spend",
        datum: {
          value: {
            constructor: form,
            fields: form === 0 ? [{ bytes: "ab".repeat(64) }] : [],
          },
        },
      },
    },
  });
  const attestation = {
    tx_hash: idFor("attestation-minted"),
    tx_index: 0,
    asset_list: [token(parameters.attestationPolicy)],
    inline_datum: {
      value: {
        fields: [{}, {}, {}, {}, {}, {}, {}, {}, { int: stated }, { int: 1 }],
      },
    },
  };
  const checkpoint = {
    tx_hash: idFor("registration-folded"),
    tx_index: 0,
    asset_list: [
      token(derived.representative.policy, derived.representative.name),
    ],
  };
  const atWallet = (n: number) => ({
    tx_hash: idOf(900 + n),
    tx_index: n,
    payment_addr: { bech32: derived.address },
    asset_list: [],
  });
  const body = (role: Role, subject?: string): Partial<TxInfo> => {
    switch (role) {
      case "registry-script-published":
        return {
          outputs: [
            {
              tx_hash: "",
              tx_index: 0,
              reference_script: { hash: scripts[subject!]! },
            },
          ],
        };
      case "registry-created":
        return {
          assets_minted: [
            token(parameters.statePolicy, registryName(parameters)),
          ],
        };
      case "registration-prepared":
        return { assets_minted: [token(scripts.hash_proof!)] };
      case "registration-booked":
        return {
          assets_minted: [
            token(parameters.applicationPolicy),
            token(scripts.booking_attestation!),
            token(scripts.hash_proof!, "bb", "-1"),
          ],
        };
      case "registration-folded":
        return {
          assets_minted: [
            token(derived.representative.policy, derived.representative.name),
            token(parameters.applicationPolicy, "bb", "-1"),
          ],
          outputs: [checkpoint],
        };
      case "attestation-policy-published":
        return {
          outputs: [
            {
              tx_hash: "",
              tx_index: 0,
              reference_script: { hash: parameters.attestationPolicy },
            },
          ],
        };
      case "wallet-funded":
        return {
          inputs: [
            {
              tx_hash: idOf(800),
              tx_index: 0,
              payment_addr: { bech32: elsewhere },
            },
          ],
          outputs: [atWallet(0)],
        };
      case "attestation-minted":
        return {
          assets_minted: [token(parameters.attestationPolicy)],
          outputs: [attestation],
        };
      case "merge":
        return {
          inputs: [atWallet(1), atWallet(2)],
          outputs: [atWallet(3)],
          plutus_contracts: [contract(1), contract(1)],
        };
      case "payment":
        return {
          inputs: [atWallet(4)],
          outputs: [atWallet(5)],
          reference_inputs: [attestation, checkpoint],
          plutus_contracts: [contract(0)],
          invalid_after: 1_000 + 20,
        };
    }
  };
  const chain: ChainAnswers = {};
  for (const t of record.transactions)
    chain[t.id] = {
      tx_hash: t.id,
      block_height: 100,
      absolute_slot: 1_000,
      tx_timestamp: (stated + 60_000) / 1000,
      invalid_after: null,
      fee: "170000",
      inputs: [],
      reference_inputs: [],
      outputs: [],
      ...body(t.role as Role, t.subject),
    };
  return { record, chain, derived };
};

const pageOf = (r: Run): string =>
  `The identity is scripted.\n\n${marker}\n\n${render(r.record, r.chain).join("\n")}\n\nAfter.\n`;
const check = (r: Run, page = pageOf(r)): string[] =>
  problems(r.record, r.chain, page, r.derived);
const txOf = (r: Run, role: Role): TxInfo =>
  r.chain[r.record.transactions.find((t) => t.role === role)!.id]!;

// ------------------------------------------------------------------ the instrument: it accepts a run and refuses what is not one

test("a run whose every transaction is the kind its role says, the payment reading the mint's attestation inside the window, is accepted", () => {
  assert.deepEqual(check(run()), []);
});

for (const role of roles)
  test(`a transaction that is none of the kind ${role} is refused under that role`, () => {
    const r = run();
    const own = txOf(r, role);
    const bare: TxInfo = {
      tx_hash: own.tx_hash,
      block_height: 100,
      absolute_slot: 1_000,
      tx_timestamp: own.tx_timestamp,
      invalid_after: own.invalid_after,
      fee: "1",
      inputs: [],
      reference_inputs: [],
      outputs: [],
    };
    r.chain[own.tx_hash] = bare;
    assert.ok(
      check(r).some((p) => p.startsWith(`${role}: `)),
      `${role} accepted a transaction that does nothing`,
    );
  });

// every pair of roles has two different kinds of transaction: exchanging their ids is a record whose labels describe the wrong
// transactions, which the page's list, regenerated from the exchanged record, agrees with
for (const [i, a] of roles.entries())
  for (const b of roles.slice(i + 1))
    test(`the ids of ${a} and ${b} exchanged are refused, whatever the list says`, () => {
      const r = run();
      const [x, y] = [a, b].map(
        (role) => r.record.transactions.find((t) => t.role === role)!,
      ) as [
        PreprodRecord["transactions"][number],
        PreprodRecord["transactions"][number],
      ];
      [x.id, y.id] = [y.id, x.id];
      const found = check(r);
      assert.ok(
        found.some((p) => p.startsWith(`${a}: `) || p.startsWith(`${b}: `)),
        `exchanging ${a} and ${b} was not noticed: ${found.join(" | ")}`,
      );
    });

// the eight publications of a deployment are one role: each id is judged for the script it is said to publish
for (const [i, a] of scriptNames.entries())
  for (const b of scriptNames.slice(i + 1))
    test(`the ids of the publications of ${a} and ${b} exchanged are refused, whatever the list says`, () => {
      const r = run();
      const [x, y] = [a, b].map(
        (subject) => r.record.transactions.find((t) => t.subject === subject)!,
      ) as [
        PreprodRecord["transactions"][number],
        PreprodRecord["transactions"][number],
      ];
      [x.id, y.id] = [y.id, x.id];
      const found = check(r);
      assert.ok(
        found.some((p) => /^registry-script-published: /.test(p)),
        `exchanging ${a} and ${b} was not noticed: ${found.join(" | ")}`,
      );
    });

for (const name of scriptNames)
  test(`the publication of ${name} that holds no script is refused`, () => {
    const r = run();
    const own = r.record.transactions.find((t) => t.subject === name)!;
    r.chain[own.id]!.outputs = [];
    assert.ok(
      check(r).some((p) => p.includes(`holds no reference script of ${name}`)),
    );
  });

for (const [name, spoil, expected] of [
  [
    "a script of the registry that the wallet's parameters name otherwise",
    (r: Run) => {
      r.record.registry.scripts.application = "99".repeat(28);
    },
    /application script of the registry is not the one/,
  ],
  [
    "two scripts of one hash",
    (r: Run) => {
      r.record.registry.scripts.hash_proof =
        r.record.registry.scripts.fact_policy!;
    },
    /one hash/,
  ],
  [
    "a script published by no listed transaction",
    (r: Run) => {
      r.record.transactions = r.record.transactions.filter(
        (t) => t.subject !== "fact_policy",
      );
    },
    /fact_policy is not published by exactly one/,
  ],
  [
    "a script published twice",
    (r: Run) => {
      r.record.transactions.find((t) => t.subject === "fact_policy")!.subject =
        "hash_proof";
    },
    /not published by exactly one/,
  ],
] as [string, (r: Run) => void, RegExp][])
  test(`${name} is refused`, () => {
    const r = run();
    spoil(r);
    assert.ok(check(r).some((p) => expected.test(p)));
  });

test("a confirmed merge carrying a fresh reference input is not a payment", () => {
  const r = run();
  const merge = txOf(r, "merge");
  const payment = txOf(r, "payment");
  merge.reference_inputs = payment.reference_inputs;
  merge.invalid_after = payment.invalid_after;
  r.record.transactions.find((t) => t.role === "payment")!.id = merge.tx_hash;
  r.record.transactions = r.record.transactions.filter(
    (t) => t.role !== "merge",
  );
  delete r.chain[payment.tx_hash];
  assert.ok(check(r).some((p) => /^payment: .*signed-spend redeemer/.test(p)));
});

const refused: [string, (r: Run) => void, RegExp][] = [
  [
    "an id edited in the record",
    (r) => {
      r.record.transactions[0]!.id = idOf(77);
    },
    /no answer for/,
  ],
  [
    "a transaction that is in no block",
    (r) => {
      txOf(r, "payment").block_height = null;
    },
    /not in a block/,
  ],
  [
    "an attestation spent instead of read",
    (r) => {
      const p = txOf(r, "payment");
      p.inputs.push(p.reference_inputs[0]!);
    },
    /spends the attestation it reads/,
  ],
  [
    "no attestation among the reference inputs",
    (r) => {
      const p = txOf(r, "payment");
      p.reference_inputs = p.reference_inputs.slice(1);
    },
    /reads 0 attestations/,
  ],
  [
    "an attestation made by a transaction that is not the listed mint",
    (r) => {
      txOf(r, "payment").reference_inputs[0]!.tx_hash = idOf(901);
    },
    /not a listed attestation mint/,
  ],
  [
    "no upper bound",
    (r) => {
      txOf(r, "payment").invalid_after = null;
    },
    /no upper bound/,
  ],
  [
    "an upper bound after the end of the window",
    (r) => {
      txOf(r, "payment").invalid_after =
        1_000 + parameters.attestationWindowMinutes * 60 + 1_000;
    },
    /after the end/,
  ],
  [
    "a payment that spends nothing from the wallet",
    (r) => {
      txOf(r, "payment").inputs = [
        {
          tx_hash: idOf(950),
          tx_index: 0,
          payment_addr: { bech32: elsewhere },
        },
      ];
    },
    /^payment: /,
  ],
  [
    "a payment under the merge redeemer",
    (r) => {
      txOf(
        r,
        "payment",
      ).plutus_contracts![0]!.input!.redeemer!.datum!.value!.constructor = 1;
    },
    /^payment: /,
  ],
  [
    "an identity not said to be scripted",
    (r) => {
      r.record.identity.kind = "wallet app";
    },
    /scripted/,
  ],
  [
    "a required role left out",
    (r) => {
      r.record.transactions = r.record.transactions.filter(
        (t) => t.role !== "wallet-funded",
      );
    },
    /no transaction of the role wallet-funded/,
  ],
  [
    "a wallet address that is not the one the parameters derive",
    (r) => {
      r.record.wallet.address = elsewhere;
    },
    /not the one its parameters derive/,
  ],
];

for (const [name, spoil, expected] of refused)
  test(`${name} is refused`, () => {
    const r = run();
    const page = pageOf(r);
    spoil(r);
    const found = check(r, page);
    assert.ok(
      found.some((p) => expected.test(p)),
      `${expected} not among: ${found.join(" | ")}`,
    );
  });

// the window is the wallet's own parameter: when it is absent, zero or not a number, no expiry can be judged against it
for (const [name, value] of [
  ["absent", undefined],
  ["zero", 0],
  ["not a number", Number.NaN],
  ["not whole", 1.5],
] as const)
  test(`a late expiry with the window ${name} is refused`, () => {
    const r = run();
    const spoiled = {
      ...parameters,
      attestationWindowMinutes: value,
    } as unknown as WalletParameters;
    r.record.wallet.parameters = spoiled;
    txOf(r, "payment").invalid_after = 1_000 + 24 * 3600;
    const found = problems(r.record, r.chain, pageOf(r), {
      ...r.derived,
      address: r.record.wallet.address,
    });
    assert.ok(
      found.some((p) => /positive number of minutes/.test(p)),
      found.join(" | "),
    );
  });

test("a guide whose list shows another id than the record's is refused", () => {
  const r = run();
  const page = pageOf(r).replace(idOf(1).slice(0, 8), "deadbeef");
  assert.ok(check(r, page).some((p) => /not the one the record/.test(p)));
});

test("a guide with no list written from the record is refused", () => {
  assert.ok(
    check(run(), "The identity is scripted.").some((p) =>
      /no list written from the record/.test(p),
    ),
  );
});

// ------------------------------------------------------------------ the record of the run on preprod

const recordFile = "docs/evidence/preprod-spend.json";
const chainFile = "docs/evidence/preprod-spend-chain.json";

test("the preprod record of the scripted run is a confirmed spend that reads a fresh attestation, every id is the kind of transaction the guide says, and the guide lists it as the record gives it", () => {
  assert.ok(
    existsSync(new URL(recordFile, root)) &&
      existsSync(new URL(chainFile, root)),
    `the documentation holds no preprod record: ${recordFile} and ${chainFile} are not there`,
  );
  const record = JSON.parse(read(recordFile)) as PreprodRecord;
  const chain = JSON.parse(read(chainFile)) as ChainAnswers;
  for (const role of requiredRoles)
    assert.ok(
      record.transactions.some((t) => t.role === role),
      `the record lists no ${role}`,
    );
  assert.deepEqual(
    problems(
      record,
      chain,
      read("docs/user-guide.md"),
      derivedOf(record.wallet.parameters),
    ),
    [],
  );
});
