import assert from "node:assert/strict";
import { test } from "node:test";
import {
  aboveCeiling,
  branchCosts,
  ceiling,
  type Report,
} from "../src/vectors/cost.js";

const unit = (title: string, mem: number, cpu: number) => ({
  title,
  status: "pass",
  execution_units: { mem, cpu },
});

const report = (signed: [number, number]): Report => ({
  modules: [
    {
      tests: [
        unit("cost_signed_branch", signed[0], signed[1]),
        unit("cost_baseline_signed", 1_000, 2_000),
        unit("cost_signed_branch_base_address_with_tokens", 1, 1),
        unit("cost_baseline_signed_base_address_with_tokens", 1, 1),
        unit("cost_merge_two_inputs", 500, 600),
        unit("cost_baseline_merge_two", 100, 200),
        unit("cost_merge_ten_inputs", 900, 1_000),
        unit("cost_baseline_merge_ten", 300, 400),
      ],
    },
  ],
});

test("the cost of a branch is the test's figure and its share beyond the transaction the harness builds", () => {
  const [signed, , two, ten] = branchCosts(report([6_000_000, 2_000_000_000]));
  assert.deepEqual(signed?.script, { memory: 5_999_000, steps: 1_999_998_000 });
  assert.deepEqual(two?.script, { memory: 400, steps: 400 });
  assert.deepEqual(ten?.script, { memory: 600, steps: 600 });
  assert.deepEqual(signed?.harness, {
    memory: 6_000_000,
    steps: 2_000_000_000,
  });
});

test("the signed branch above half of preprod's limits is reported, at the limit it is not", () => {
  assert.deepEqual(
    aboveCeiling(branchCosts(report([ceiling.memory, ceiling.steps]))),
    [],
  );
  assert.deepEqual(aboveCeiling(branchCosts(report([ceiling.memory + 1, 1]))), [
    "signed, enterprise destination",
  ]);
  assert.deepEqual(aboveCeiling(branchCosts(report([1, ceiling.steps + 1]))), [
    "signed, enterprise destination",
  ]);
});

test("a report that lacks a cost test, repeats one or has one that failed is refused", () => {
  const complete = report([1, 1]);
  const [first] = complete.modules;
  assert.ok(first);
  assert.throws(() =>
    branchCosts({ modules: [{ tests: first.tests.slice(1) }] }),
  );
  assert.throws(() =>
    branchCosts({ modules: [{ tests: [...first.tests, ...first.tests] }] }),
  );
  assert.throws(() =>
    branchCosts({
      modules: [{ tests: first.tests.map((t) => ({ ...t, status: "fail" })) }],
    }),
  );
});

test("the costlier signed shape is held to the same ceiling", () => {
  const heavy = report([1, 1]);
  const [module] = heavy.modules;
  assert.ok(module);
  const tests = module.tests.map((t) =>
    t.title === "cost_signed_branch_base_address_with_tokens"
      ? { ...t, execution_units: { mem: ceiling.memory + 1, cpu: 1 } }
      : t,
  );
  assert.deepEqual(aboveCeiling(branchCosts({ modules: [{ tests }] })), [
    "signed, base address destination with a stake part, change carrying tokens",
  ]);
});
