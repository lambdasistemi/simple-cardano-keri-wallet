/** An opened Singular vault: the payment key of the account that pays fees, never exposed as bytes. */
export type Vault = {
  /** The blake2b-224 hash of the verification key, in hexadecimal. */
  keyHash: string;
  /** The enterprise address of the key on a network: 0 for a test network, 1 for mainnet. */
  address(network: 0 | 1): string;
  /** A verification key and the Ed25519 signature of a transaction body hash by the key. */
  witness(bodyHash: Uint8Array): {
    publicKey: Uint8Array;
    signature: Uint8Array;
  };
};

/** Open a vault file with its passphrase. A wrong passphrase, a corrupt file and a file that is not a vault give one refusal. */
export const openVault = (_file: string, _passphrase: string): Vault => {
  throw new Error("not implemented: openVault");
};
