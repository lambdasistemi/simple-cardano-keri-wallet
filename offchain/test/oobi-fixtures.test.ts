import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";
import { frameStream } from "../src/layouts/cesr-stream.js";
import { selectKel } from "../src/layouts/key-event-log.js";
import {
  cases,
  identifiers,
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
    // the cut of the witness answer, which ckeri was never given uncut
    "EK6IVeXOKVpbGSO0O_Hjr_8081aFR7ywmC3PSxuMSU-y-kel-from-witness.cesr":
      "3ad2df7be1073f42cbfa0faa543a3f429fd78e82c2d9214e4889fdc4d00be2a6",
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

test("the cut of the witness answer differs from the file cut from the KERIA answer only in the first-seen time of the last attachment, found by framing", () => {
  const keria = selectKel(
    frameStream(recorded("agent-oobi.cesr")),
    identifiers.agent,
  );
  const witness = selectKel(
    frameStream(recorded("wit-5642.cesr")),
    identifiers.agent,
  );
  assert.equal(
    sha256(witness),
    "3ad2df7be1073f42cbfa0faa543a3f429fd78e82c2d9214e4889fdc4d00be2a6",
  );
  assert.equal(
    sha256(keria),
    "23106e4eb8c3eb06cf74d582b755eb0e65e113017acc9c0b0b738263a4af5e72",
  );
  assert.equal(witness.length, keria.length);
  const event = frameStream(keria)[0]!;
  assert.equal(event.end, keria.length, "one event in each file");
  // the first-seen time is the last item of the last group: a counter -EAB, a sequence couple, a date-time of 32 characters
  const time = (file: Uint8Array) =>
    new TextDecoder().decode(file.slice(event.end - 32, event.end));
  const counter = (file: Uint8Array) =>
    new TextDecoder().decode(file.slice(event.end - 64, event.end - 60));
  assert.equal(counter(keria), "-EAB");
  assert.equal(counter(witness), "-EAB");
  for (const file of [keria, witness])
    assert.match(
      time(file),
      /^\d{4}-\d\d-\d\dT\d\dc\d\dc\d\dd\d{6}p\d\dc\d\d$/,
    );
  assert.notEqual(time(keria), time(witness));
  const differing = [...keria.keys()].filter((at) => keria[at] !== witness[at]);
  assert.ok(differing.length > 0, "the two files are the same");
  assert.ok(
    differing.every((at) => at >= event.end - 32),
    `bytes differ before the first-seen time: ${differing}`,
  );
});

test("the five recorded answers give five distinct files", () => {
  const out = new Set(
    cases.map(({ answer, identifier }) =>
      sha256(selectKel(frameStream(recorded(answer)), identifier)),
    ),
  );
  assert.equal(out.size, 5);
});
