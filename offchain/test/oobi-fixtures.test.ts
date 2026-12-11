import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";
import { frameStream } from "../src/layouts/cesr-stream.js";
import { selectKel } from "../src/layouts/key-event-log.js";
import {
  cases,
  recorded,
  recordedHashes,
  same,
  sha256,
} from "./support/oobi.js";

const folder = new URL("../../../fixtures/oobi/", import.meta.url);

test("every recorded file is the file in the folder's list, byte for byte", () => {
  const hashes = recordedHashes();
  const files = readdirSync(folder).filter((f) => f.endsWith(".cesr"));
  assert.ok(files.length >= 9, `${files.length} recorded files`);
  assert.deepEqual([...hashes.keys()].sort(), files.sort());
  for (const [name, hash] of hashes)
    assert.equal(sha256(recorded(name)), hash, name);
});

test("the accepted files are the ones ckeri took on preprod", () => {
  const taken: Record<string, string> = {
    "EK6IVeXOKVpbGSO0O_Hjr_8081aFR7ywmC3PSxuMSU-y-kel.cesr":
      "23106e4eb8c3eb06cf74d582b755eb0e65e113017acc9c0b0b738263a4af5e72",
    "EK6IVeXOKVpbGSO0O_Hjr_8081aFR7ywmC3PSxuMSU-y-rot1-kel.cesr":
      "df0683c51f135d756766101d556e9e3ef31e717d4bc41dba71f28411d93cb10e",
    "EBE1qufNz9jSMWfxwOBcA8i9VIbEsaZp6kSybwEEpedU-kel.cesr":
      "2bf6fb40d02cf16c44bd5d24ea70b1b98add59fa6864aeb7760ed92b2c431c43",
    "EBE1qufNz9jSMWfxwOBcA8i9VIbEsaZp6kSybwEEpedU-rot1-kel.cesr":
      "64bc1ba335d3ee81d7d94fdb18978931d856ab1b2ff5155a9f10b0e4c5e41f8c",
  };
  for (const [name, hash] of Object.entries(taken))
    assert.equal(sha256(recorded(name)), hash, name);
});

test("the fixture check can fail: a recorded file with one byte changed no longer has its hash", () => {
  const bytes = recorded("agent-oobi.cesr").slice();
  bytes[bytes.length - 1]! ^= 1;
  assert.notEqual(sha256(bytes), recordedHashes().get("agent-oobi.cesr"));
});

for (const { answer, identifier, accepted } of cases) {
  test(`${answer}: the kept events are the file ckeri accepted, byte for byte`, () => {
    const kept = selectKel(frameStream(recorded(answer)), identifier);
    assert.equal(sha256(kept), sha256(recorded(accepted)));
    assert.ok(same(kept, recorded(accepted)));
  });
}

test("the five recorded answers give three distinct accepted files for two identifiers", () => {
  const out = new Set(
    cases.map(({ answer, identifier }) =>
      sha256(selectKel(frameStream(recorded(answer)), identifier)),
    ),
  );
  assert.equal(out.size, 4);
});
