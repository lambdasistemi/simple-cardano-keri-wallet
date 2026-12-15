import { createPrivateKey, createPublicKey, sign } from "node:crypto";
import { concat, fromHex } from "../layouts/bytes.js";

export type Signer = {
  publicKey: Uint8Array;
  sign: (message: Uint8Array) => Uint8Array;
};

const pkcs8Prefix = fromHex("302e020100300506032b657004220420");

/** The Ed25519 signer of a 32-byte seed. */
export const signerFromSeed = (seed: Uint8Array): Signer => {
  const key = createPrivateKey({
    key: Buffer.from(concat(pkcs8Prefix, seed)),
    format: "der",
    type: "pkcs8",
  });
  const publicKey = new Uint8Array(
    createPublicKey(key).export({ format: "der", type: "spki" }).subarray(-32),
  );
  return {
    publicKey,
    sign: (message) => new Uint8Array(sign(null, message, key)),
  };
};

/** An Ed25519 signer whose key is the given byte repeated 32 times: fixed test keys, never used elsewhere. */
export const testSigner = (byte: number): Signer =>
  signerFromSeed(new Uint8Array(32).fill(byte));
