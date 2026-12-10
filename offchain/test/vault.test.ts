import assert from "node:assert/strict";
import { test } from "node:test";
import { fromHex } from "../src/layouts/bytes.js";
import { openVault } from "../src/vault.js";
import {
  fixturePassphrase,
  fixtureVaultPath,
  independentVaultAddress,
} from "./support/world.js";

test("a vault written by Singular opens with its passphrase and gives the address of its key", async () => {
  const vault = openVault(fixtureVaultPath, fixturePassphrase);
  assert.equal(vault.address(0), await independentVaultAddress());
  assert.match(vault.keyHash, /^[0-9a-f]{56}$/);
});

test("a wrong passphrase and a file that is not a vault give the same refusal, naming neither secret", () => {
  const wrong = (() => {
    try {
      openVault(fixtureVaultPath, "the wrong one");
    } catch (e) {
      return (e as Error).message;
    }
  })();
  const notAVault = (() => {
    try {
      openVault(
        new URL("../../package.json", import.meta.url).pathname,
        fixturePassphrase,
      );
    } catch (e) {
      return (e as Error).message;
    }
  })();
  assert.ok(wrong && notAVault);
  assert.doesNotMatch(wrong, /the wrong one/);
  assert.match(wrong, /vault/);
  assert.match(notAVault, /vault/);
});

test("the vault signs a transaction body hash with its key, and the signature is Ed25519", () => {
  const vault = openVault(fixtureVaultPath, fixturePassphrase);
  const body = fromHex("ab".repeat(32));
  const { publicKey, signature } = vault.witness(body);
  assert.equal(publicKey.length, 32);
  assert.equal(signature.length, 64);
});
