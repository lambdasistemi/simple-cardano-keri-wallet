import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { cip45Approver, type Link, type WalletApi } from "../src/approval.js";
import { decodeSignature } from "../src/layouts/cesr.js";
import { Refusal } from "../src/refusal.js";

const recorded = JSON.parse(
  readFileSync(
    new URL("../../../fixtures/preprod/signed-payload.json", import.meta.url),
    "utf8",
  ),
) as { identifier: { id: string }; payload: string; signature: string };

const link = (wallet: Promise<WalletApi>, closed: string[] = []): Link => ({
  address: "bJJhMMCdNooRBkpteNraheAh9gBdTvTE1u",
  wallet,
  close: () => void closed.push("closed"),
});

const walletAnswering = (
  id: string,
  signature: string,
  asked: string[] = [],
): WalletApi => ({
  experimental: {
    getKeriIdentifier: async () => ({ id }),
    signKeri: async (identifier, payload) => {
      asked.push(`${identifier} ${payload}`);
      return signature;
    },
  },
});

const approver = (
  open: () => Promise<Link>,
  timeoutSeconds = 5,
  report: string[] = [],
) =>
  cip45Approver({
    identifier: recorded.identifier.id,
    timeoutSeconds,
    report: (line) => report.push(line),
    showQr: async () => "[qr]",
    open,
  });

test("the wallet app is shown the link, asked to sign the text for the identity, and its signature is returned as bytes", async () => {
  const asked: string[] = [];
  const closed: string[] = [];
  const said: string[] = [];
  const text = new TextEncoder().encode(recorded.payload);
  const signature = await approver(
    async () =>
      link(
        Promise.resolve(
          walletAnswering(recorded.identifier.id, recorded.signature, asked),
        ),
        closed,
      ),
    5,
    said,
  ).approve(text);
  assert.deepEqual(signature, decodeSignature(recorded.signature));
  assert.deepEqual(asked, [`${recorded.identifier.id} ${recorded.payload}`]);
  assert.deepEqual(closed, ["closed"]);
  assert.ok(
    said.some((l) => l.includes("bJJhMMCdNooRBkpteNraheAh9gBdTvTE1u")),
    "the link was not shown",
  );
  assert.ok(said.includes("[qr]"), "the QR code was not shown");
});

test("a wallet app that is another identity is refused, naming both identifiers, and the link is closed", async () => {
  const closed: string[] = [];
  const other = "EAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
  await assert.rejects(
    approver(async () =>
      link(Promise.resolve(walletAnswering(other, recorded.signature)), closed),
    ).approve(new Uint8Array(1)),
    (error: Error) => {
      assert.ok(error instanceof Refusal);
      assert.ok(error.message.includes(other.slice(0, 8)));
      assert.ok(error.message.includes(recorded.identifier.id.slice(0, 8)));
      return true;
    },
  );
  assert.deepEqual(closed, ["closed"]);
});

test("a wallet app that does not answer in time is refused, with the link closed", async () => {
  const closed: string[] = [];
  await assert.rejects(
    approver(
      async () => link(new Promise<WalletApi>(() => {}), closed),
      0.05,
    ).approve(new Uint8Array(1)),
    /did not sign within/,
  );
  assert.deepEqual(closed, ["closed"]);
});

test("an answer that is not a CESR Ed25519 signature is refused", async () => {
  await assert.rejects(
    approver(async () =>
      link(
        Promise.resolve(
          walletAnswering(recorded.identifier.id, "not a signature"),
        ),
      ),
    ).approve(new Uint8Array(1)),
    /CESR/,
  );
});
