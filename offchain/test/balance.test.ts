import assert from "node:assert/strict";
import { test } from "node:test";
import * as C from "@emurgo/cardano-serialization-lib-nodejs";
import { koios } from "../src/chain/koios.js";
import { replayTransport } from "../src/chain/transport.js";
import { formatBalance, readBalance } from "../src/balance.js";
import {
  describeCheckpoint,
  judgeCheckpoint,
  representativeAsset,
} from "../src/checkpoint.js";
import { folder, sckw, walletFile } from "./support/cli.js";
import {
  awaitingTermination,
  bornAt,
  bornAtOf,
  frozen,
  keyOf,
  poisoned,
  unreadable,
} from "./support/datum.js";
import { replayServer } from "./support/replay-server.js";
import {
  parameters,
  recordedCheckpoint,
  recording,
  wallet,
  walletAddress,
} from "./support/world.js";

const recorded = koios(replayTransport(recording));

test("the representative asset is the one the registry holds for the identifier", async () => {
  const holder = await recordedCheckpoint();
  const asset = representativeAsset(parameters);
  const held = holder.assets.find((a) => a.policy === asset.policy);
  assert.ok(held, "the recorded holder carries no asset of that policy");
  assert.equal(held.name, asset.name);
});

test("the live checkpoint is usable once its window has passed, and names its current key", async () => {
  const holder = await recordedCheckpoint();
  const born = bornAtOf(holder);
  const state = judgeCheckpoint(
    holder,
    parameters,
    born + parameters.windowMilliseconds,
  );
  assert.deepEqual(state, { usable: true, key: keyOf(holder) });
});

test("a checkpoint younger than the window is too young, until the moment the window ends", async () => {
  const holder = await recordedCheckpoint();
  const born = bornAtOf(holder);
  const until = born + parameters.windowMilliseconds;
  assert.deepEqual(judgeCheckpoint(holder, parameters, until - 1), {
    usable: false,
    reasons: [{ kind: "too-young", untilMilliseconds: until }],
  });
});

test("a frozen checkpoint and a poisoned one each say so", async () => {
  const holder = await recordedCheckpoint();
  const now = bornAtOf(holder) + parameters.windowMilliseconds;
  assert.deepEqual(judgeCheckpoint(frozen(holder), parameters, now), {
    usable: false,
    reasons: [{ kind: "frozen" }],
  });
  assert.deepEqual(judgeCheckpoint(poisoned(holder), parameters, now), {
    usable: false,
    reasons: [{ kind: "poisoned" }],
  });
});

test("a checkpoint awaiting termination, a missing one and an unreadable one are each unusable", async () => {
  const holder = await recordedCheckpoint();
  const now = bornAtOf(holder) + parameters.windowMilliseconds;
  assert.deepEqual(
    judgeCheckpoint(awaitingTermination(holder), parameters, now),
    {
      usable: false,
      reasons: [{ kind: "awaiting-termination" }],
    },
  );
  assert.deepEqual(judgeCheckpoint(undefined, parameters, now), {
    usable: false,
    reasons: [{ kind: "no-checkpoint" }],
  });
  assert.deepEqual(judgeCheckpoint(unreadable(holder), parameters, now), {
    usable: false,
    reasons: [{ kind: "unreadable" }],
  });
});

test("every state is described in one line that says whether a payment can go through", async () => {
  const holder = await recordedCheckpoint();
  const now = bornAtOf(holder) + parameters.windowMilliseconds;
  const lines = [
    describeCheckpoint(judgeCheckpoint(holder, parameters, now)),
    describeCheckpoint(judgeCheckpoint(frozen(holder), parameters, now)),
    describeCheckpoint(judgeCheckpoint(poisoned(holder), parameters, now)),
    describeCheckpoint(judgeCheckpoint(holder, parameters, now - 1)),
    describeCheckpoint(
      judgeCheckpoint(awaitingTermination(holder), parameters, now),
    ),
    describeCheckpoint(judgeCheckpoint(undefined, parameters, now)),
  ];
  assert.match(lines[0]!, /usable/);
  assert.match(lines[1]!, /frozen/);
  assert.match(lines[2]!, /poisoned/);
  assert.match(lines[3]!, /too young/);
  assert.match(lines[4]!, /awaiting termination/);
  assert.match(lines[5]!, /no checkpoint/);
  for (const line of lines) assert.doesNotMatch(line, /\n/);
  assert.equal(new Set(lines).size, 6);
});

test("the balance lists every output of the wallet address and the state of the checkpoint", async () => {
  const balance = await readBalance({ chain: recorded, wallet: wallet() });
  const onChain = await recorded.outputsAt(walletAddress);
  assert.ok(onChain.length >= 3);
  assert.equal(balance.address, walletAddress);
  assert.deepEqual(
    balance.outputs.map((o) => o.reference).sort((a, b) => a.index - b.index),
    onChain.map((o) => o.reference).sort((a, b) => a.index - b.index),
  );
  assert.equal(balance.checkpoint.usable, true);
});

test("sckw balance prints the address, each output with its lovelace and the checkpoint state", async () => {
  const server = await replayServer(recording);
  try {
    const dir = folder({
      "singular.json": { "koios-url": server.url, "network-magic": 1 },
      "sckw.json": walletFile(),
    });
    const run = await sckw(["balance"], { cwd: dir });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, new RegExp(walletAddress));
    for (const o of await recorded.outputsAt(walletAddress)) {
      const line = run.stdout
        .split("\n")
        .find((l) =>
          l.includes(`${o.reference.transactionId}#${o.reference.index}`),
        );
      assert.ok(
        line,
        `no line for ${o.reference.transactionId}#${o.reference.index}`,
      );
      assert.ok(line.includes(o.lovelace.toString()), line);
    }
    assert.match(run.stdout, /^checkpoint: usable/m);
    assert.equal(
      run.stdout,
      formatBalance(await readBalance({ chain: recorded, wallet: wallet() })),
    );
  } finally {
    await server.close();
  }
});

test("sckw refuses to start when the live holder of the representative asset sits at another credential", async () => {
  const server = await replayServer(recording);
  try {
    const other = "aa".repeat(28);
    const dir = folder({
      "singular.json": { "koios-url": server.url, "network-magic": 1 },
      "sckw.json": walletFile({ "checkpoint-credential": other }),
    });
    const run = await sckw(["balance"], { cwd: dir });
    const holder = await recordedCheckpoint();
    const actual = C.Address.from_bech32(holder.address).to_hex().slice(2, 58);
    assert.equal(run.status, 1);
    assert.equal(run.stdout, "");
    assert.match(run.stderr, new RegExp(actual));
    assert.match(run.stderr, new RegExp(other));
    assert.ok(
      !server.requests.some((r) => r.path === "/address_utxos"),
      "the wallet address was read before the holder was checked",
    );
  } finally {
    await server.close();
  }
});

test("a moment before the checkpoint is old enough, sckw balance says too young and until when", async () => {
  const holder = await recordedCheckpoint();
  const state = judgeCheckpoint(
    bornAt(holder, bornAtOf(holder) + 10 * 365 * 24 * 3600 * 1000),
    parameters,
    bornAtOf(holder),
  );
  assert.equal(state.usable, false);
  assert.match(
    describeCheckpoint(state),
    /too young until \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z/,
  );
});

test("sckw balance prints the chain tip it read, as its slot and its time, so that an expiry can be checked with the same command", async () => {
  const server = await replayServer(recording);
  try {
    const dir = folder({
      "singular.json": { "koios-url": server.url, "network-magic": 1 },
      "sckw.json": walletFile(),
    });
    const run = await sckw(["balance"], { cwd: dir });
    assert.equal(run.status, 0, run.stderr);
    const tip = await recorded.tip();
    const time = new Date(tip.timeMilliseconds)
      .toISOString()
      .replace(".000", "");
    assert.ok(
      run.stdout.split("\n").includes(`chain tip: slot ${tip.slot} (${time})`),
      run.stdout,
    );
  } finally {
    await server.close();
  }
});
