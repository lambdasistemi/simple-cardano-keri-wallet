import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { bech32Decode } from "../src/layouts/bech32.js";
import { fromHex, hex, utf8 } from "../src/layouts/bytes.js";
import { constr, encodePlutusData } from "../src/layouts/plutus-data.js";
import {
  parametersData,
  walletAddress,
  type WalletParameters,
} from "../src/layouts/wallet-address.js";

const environment = (name: string): string => {
  const value = process.env[name];
  assert.ok(value, `${name} must be set`);
  return value;
};

const blueprint = JSON.parse(
  readFileSync(environment("SCKW_BLUEPRINT"), "utf8"),
) as {
  validators: { title: string; compiledCode: string }[];
};
const compiledCode = blueprint.validators.find(
  (v) => v.title === "wallet.wallet.spend",
)?.compiledCode;
assert.ok(compiledCode, "the blueprint has the wallet's spend handler");

const preprodCheckpointAddress =
  "addr_test1wqr8p58yegmkn77qmksy9k888yhkfrqj98gk4qt2mwvk6gsf03ks7";

const preprod: WalletParameters = {
  network: 0,
  statePolicy: "7d80a4f24efd11171d8cbba9ad46cff79b444bd1316430bc00f0d57f",
  seed: {
    transactionId:
      "1cde4118536067ab99cf0e26da5c64b91133e5d4ed62ef55a247518a30991e77",
    index: 1,
  },
  identifier: "EK6IVeXOKVpbGSO0O_Hjr_8081aFR7ywmC3PSxuMSU-y",
  checkpointCredential: hex(
    bech32Decode(preprodCheckpointAddress).bytes.slice(1),
  ),
  windowMilliseconds: 300000,
  applicationPolicy: "c1".repeat(28),
  attestationPolicy: "a7".repeat(28),
  attestationWindowMinutes: 15,
};

const parameterSets: WalletParameters[] = [
  preprod,
  {
    ...preprod,
    network: 1,
    windowMilliseconds: 0,
    checkpointCredential: "ab".repeat(28),
    attestationWindowMinutes: 1,
  },
  {
    ...preprod,
    seed: { ...preprod.seed, index: 0 },
    identifier: `E${"A".repeat(43)}`,
    checkpointCredential: "cd".repeat(28),
    applicationPolicy: "c2".repeat(28),
  },
];

const aiken = (...args: string[]): string => {
  const result = spawnSync(environment("SCKW_AIKEN"), args, {
    encoding: "utf8",
  });
  assert.equal(result.status, 0, `${args.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
};

// `blueprint hash` and `blueprint address` look for a project manifest next to the blueprint.
const appliedByAiken = (
  p: WalletParameters,
): { directory: string; applied: string } => {
  const directory = mkdtempSync(join(tmpdir(), "sckw-apply-"));
  writeFileSync(
    join(directory, "aiken.toml"),
    'name = "a/b"\nversion = "0.0.0"\ncompiler = "v1.1.23"\nplutus = "v3"\n',
  );
  const applied = join(directory, "applied.json");
  aiken(
    "blueprint",
    "apply",
    "-i",
    environment("SCKW_BLUEPRINT"),
    "-o",
    applied,
    "-m",
    "wallet",
    "-v",
    "wallet",
    hex(encodePlutusData(parametersData(p))),
  );
  return { directory, applied };
};

const hashByAiken = (p: WalletParameters): string => {
  const { directory, applied } = appliedByAiken(p);
  return aiken(
    "blueprint",
    "hash",
    "-i",
    applied,
    "-m",
    "wallet",
    "-v",
    "wallet",
    directory,
  );
};

const addressByAiken = (p: WalletParameters): string => {
  const { directory, applied } = appliedByAiken(p);
  return aiken(
    "blueprint",
    "address",
    "-i",
    applied,
    "-m",
    "wallet",
    "-v",
    "wallet",
    ...(p.network === 1 ? ["--mainnet"] : []),
    directory,
  );
};

test("the script hash is the one Aiken computes after applying the same parameters", () => {
  assert.ok(parameterSets.length > 1);
  for (const p of parameterSets) {
    assert.equal(walletAddress(compiledCode, p).scriptHash, hashByAiken(p));
  }
});

test("another parameter gives another script hash", () => {
  const hashes = new Set(
    parameterSets.map((p) => walletAddress(compiledCode, p).scriptHash),
  );
  assert.equal(hashes.size, parameterSets.length);
  const [first] = parameterSets;
  assert.ok(first);
  for (const changed of [
    { ...first, windowMilliseconds: first.windowMilliseconds + 1 },
    { ...first, network: 1 as const },
    {
      ...first,
      applicationPolicy: `${first.applicationPolicy.slice(0, -1)}0`,
    },
    {
      ...first,
      attestationPolicy: `${first.attestationPolicy.slice(0, -1)}0`,
    },
    {
      ...first,
      attestationWindowMinutes: first.attestationWindowMinutes + 1,
    },
    { ...first, identifier: `${first.identifier.slice(0, -1)}B` },
    { ...first, seed: { ...first.seed, index: first.seed.index + 1 } },
    { ...first, statePolicy: `${first.statePolicy.slice(0, -1)}0` },
    {
      ...first,
      checkpointCredential: `${first.checkpointCredential.slice(0, -1)}3`,
    },
  ]) {
    assert.notEqual(
      walletAddress(compiledCode, changed).scriptHash,
      walletAddress(compiledCode, first).scriptHash,
    );
  }
});

test("without a stake part the address is the one Aiken derives for the network", () => {
  for (const p of parameterSets) {
    const { scriptHash, address } = walletAddress(compiledCode, p);
    const { hrp, bytes } = bech32Decode(address);
    assert.equal(hrp, p.network === 0 ? "addr_test" : "addr");
    assert.equal(hex(bytes), `${(0x70 | p.network).toString(16)}${scriptHash}`);
    assert.equal(address, addressByAiken(p));
  }
});

test("a stake part adds its hash to the address and leaves the script hash alone", () => {
  const p = parameterSets[0];
  assert.ok(p);
  const plain = walletAddress(compiledCode, p);
  for (const [kind, header] of [
    ["key", 0x10],
    ["script", 0x30],
  ] as const) {
    const stake = { kind, hash: "5a".repeat(28) };
    const staked = walletAddress(compiledCode, p, stake);
    assert.equal(staked.scriptHash, plain.scriptHash);
    assert.equal(
      hex(bech32Decode(staked.address).bytes),
      `${(header | p.network).toString(16)}${plain.scriptHash}${stake.hash}`,
    );
  }
  assert.throws(() =>
    walletAddress(compiledCode, p, { kind: "key", hash: "5a".repeat(27) }),
  );
  assert.equal(fromHex(plain.scriptHash).length, 28);
});

test("the parameters are the nine fields of the script's type, the attestation ones last", () => {
  const data = parametersData(preprod);
  assert.deepEqual(
    encodePlutusData(data),
    encodePlutusData(
      constr(
        0,
        0n,
        fromHex(preprod.statePolicy),
        constr(
          0,
          fromHex(preprod.seed.transactionId),
          BigInt(preprod.seed.index),
        ),
        utf8(preprod.identifier),
        fromHex(preprod.checkpointCredential),
        BigInt(preprod.windowMilliseconds),
        fromHex(preprod.applicationPolicy),
        fromHex(preprod.attestationPolicy),
        BigInt(preprod.attestationWindowMinutes),
      ),
    ),
  );
});

test("an attestation window below one minute and a policy that is not 28 bytes are refused", () => {
  assert.throws(() =>
    parametersData({ ...preprod, attestationWindowMinutes: 0 }),
  );
  assert.throws(() =>
    parametersData({ ...preprod, attestationWindowMinutes: 1.5 }),
  );
  assert.throws(() =>
    parametersData({ ...preprod, attestationPolicy: "a7".repeat(27) }),
  );
  assert.throws(() =>
    parametersData({ ...preprod, applicationPolicy: "C1".repeat(28) }),
  );
});
