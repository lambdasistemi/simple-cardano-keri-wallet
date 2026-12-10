import assert from "node:assert/strict";
import { createPublicKey, verify } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { bech32Encode } from "../src/layouts/bech32.js";
import { fromHex, hex } from "../src/layouts/bytes.js";
import { encodePlutusData } from "../src/layouts/plutus-data.js";
import { redeemer } from "../src/layouts/redeemer.js";
import { signedText } from "../src/layouts/signed-text.js";
import {
  parametersData,
  walletAddress,
  type StakePart,
  type WalletParameters,
} from "../src/layouts/wallet-address.js";
import { differing, generateVectors } from "../src/vectors/generate.js";

const directory = new URL("../../../docs/vectors/", import.meta.url);
const committed = (name: string): any =>
  JSON.parse(readFileSync(new URL(name, directory), "utf8"));

const blueprintPath = process.env.SCKW_BLUEPRINT;
assert.ok(
  blueprintPath,
  "SCKW_BLUEPRINT must name the blueprint of the script",
);
const compiledCode = (
  JSON.parse(readFileSync(blueprintPath, "utf8")) as {
    validators: { title: string; compiledCode: string }[];
  }
).validators.find((v) => v.title === "wallet.wallet.spend")?.compiledCode;
assert.ok(compiledCode);
const costReportPath = process.env.SCKW_COST_REPORT;
assert.ok(
  costReportPath,
  "SCKW_COST_REPORT must name the cost report of the script",
);
const costReport = JSON.parse(readFileSync(costReportPath, "utf8"));

const verifies = (key: string, message: string, signature: string): boolean =>
  verify(
    null,
    fromHex(message),
    createPublicKey({
      key: Buffer.from(`302a300506032b6570032100${key}`, "hex"),
      format: "der",
      type: "spki",
    }),
    fromHex(signature),
  );

test("every signed text vector is what the layout writes and what the test key signed", () => {
  const file = committed("signed-text-v1.json");
  assert.ok(file.vectors.length >= 6);
  for (const v of file.vectors) {
    const text = signedText({
      spent: v.spent,
      paymentAddress: v.payment.address,
      paymentLovelace: BigInt(v.payment.lovelace),
      ...(v.change === null ? {} : { changeLovelace: BigInt(v.change) }),
    });
    assert.equal(hex(text), v.textHex, v.id);
    assert.equal(Buffer.from(text).toString("utf8"), v.text, v.id);
    assert.ok(verifies(file.signer.publicKey, v.textHex, v.signature), v.id);
    assert.ok(
      !verifies(file.signer.publicKey, v.alteredTextHex, v.signature),
      `${v.id}: altered text`,
    );
    assert.ok(
      verifies(
        file.signer.publicKey,
        v.alteredTextHex,
        v.signatureOfAlteredText,
      ),
      `${v.id}: altered signature`,
    );
    assert.ok(
      !verifies(file.signer.publicKey, v.textHex, v.signatureByOtherKey),
      `${v.id}: other key`,
    );
    assert.ok(
      verifies(file.otherSigner.publicKey, v.textHex, v.signatureByOtherKey),
      `${v.id}: other key signs`,
    );
    assert.equal(hex(text).length, v.alteredTextHex.length);
    assert.notEqual(hex(text), v.alteredTextHex);
  }
});

test("the destinations no text can name are refused by the layout, and are valid addresses otherwise", () => {
  const file = committed("signed-text-v1.json");
  assert.ok(file.refusedDestinations.length >= 3);
  for (const r of file.refusedDestinations) {
    assert.equal(
      bech32Encode(
        r.network === 0 ? "addr_test" : "addr",
        fromHex(r.addressBytes),
      ),
      r.address,
      r.id,
    );
    assert.throws(
      () =>
        signedText({
          spent: file.vectors[0].spent,
          paymentAddress: r.address,
          paymentLovelace: 1n,
        }),
      Error,
      r.id,
    );
  }
  const first = file.vectors[0];
  assert.ok(
    signedText({
      spent: first.spent,
      paymentAddress: first.payment.address,
      paymentLovelace: 1n,
    }).length > 0,
  );
});

test("every redeemer vector is what the layout writes", () => {
  const file = committed("redeemer-v1.json");
  assert.ok(file.vectors.length >= 4);
  for (const v of file.vectors) {
    const form =
      v.kind === "merge"
        ? ({ kind: "merge" } as const)
        : ({
            kind: "signed",
            signature: fromHex(v.signature),
            paymentIndex: v.paymentIndex,
            ...(v.changeIndex === undefined
              ? {}
              : { changeIndex: v.changeIndex }),
          } as const);
    assert.equal(hex(encodePlutusData(redeemer(form))), v.cbor, v.id);
  }
});

test("every wallet address vector is what the layout derives from the compiled script", () => {
  const file = committed("wallet-address-v1.json");
  assert.ok(file.vectors.length >= 4);
  for (const v of file.vectors as {
    id: string;
    parameters: WalletParameters;
    parametersCbor: string;
    stakePart: StakePart | null;
    scriptHash: string;
    address: string;
  }[]) {
    assert.equal(
      hex(encodePlutusData(parametersData(v.parameters))),
      v.parametersCbor,
      v.id,
    );
    const derived = walletAddress(
      compiledCode,
      v.parameters,
      v.stakePart ?? undefined,
    );
    assert.equal(derived.scriptHash, v.scriptHash, v.id);
    assert.equal(derived.address, v.address, v.id);
  }
});

test("the published directory holds exactly the files the generator writes, and one edited byte is noticed", () => {
  const generated = generateVectors(compiledCode, costReport);
  const onDisk = Object.fromEntries(
    readdirSync(directory)
      .filter((name) => name.endsWith(".json"))
      .map((name) => [name, readFileSync(new URL(name, directory), "utf8")]),
  );
  assert.deepEqual(differing(onDisk, generated), []);
  const [name] = Object.keys(onDisk);
  assert.ok(name);
  const edited = {
    ...onDisk,
    [name]: onDisk[name]!.replace(/[0-9a-f]/, (c) => (c === "0" ? "1" : "0")),
  };
  assert.deepEqual(differing(edited, generated), [name]);
  const { [name]: _removed, ...missing } = onDisk;
  assert.deepEqual(differing(missing, generated), [name]);
  assert.deepEqual(
    differing({ ...onDisk, "extra-v1.json": "{}\n" }, generated),
    ["extra-v1.json"],
  );
});
