// The cost of the script's branches, as `aiken check` reports the cost tests of the wallet's script.
//
// A cost test runs the script on a complete transaction the harness builds first, so its figure is an upper
// bound of the script's own cost; a second test builds the same transaction and does nothing else, and the
// difference is the script's own share.

export type Report = {
  modules: {
    tests: {
      title: string;
      status: string;
      execution_units: { mem: number; cpu: number };
    }[];
  }[];
};

export type Cost = { memory: number; steps: number };

export type BranchCost = {
  branch: string;
  harness: Cost;
  transaction: Cost;
  script: Cost;
};

/** Half of preprod's per-transaction limits: the signed branch must leave room for the fee payer's inputs. */
export const ceiling: Cost = { memory: 8_750_000, steps: 5_000_000_000 };

const branches = [
  {
    branch: "signed, enterprise destination",
    test: "cost_signed_branch",
    baseline: "cost_baseline_signed",
  },
  {
    branch:
      "signed, base address destination with a stake part, change carrying tokens",
    test: "cost_signed_branch_base_address_with_tokens",
    baseline: "cost_baseline_signed_base_address_with_tokens",
  },
  {
    branch: "merge of two outputs",
    test: "cost_merge_two_inputs",
    baseline: "cost_baseline_merge_two",
  },
  {
    branch: "merge of ten outputs",
    test: "cost_merge_ten_inputs",
    baseline: "cost_baseline_merge_ten",
  },
] as const;

const figure = (report: Report, title: string): Cost => {
  const found = report.modules
    .flatMap((m) => m.tests)
    .filter((t) => t.title === title);
  const [test] = found;
  if (found.length !== 1 || test === undefined)
    throw new Error(`the report has ${found.length} tests named ${title}`);
  if (test.status !== "pass") throw new Error(`${title} did not pass`);
  return { memory: test.execution_units.mem, steps: test.execution_units.cpu };
};

export const branchCosts = (report: Report): BranchCost[] =>
  branches.map(({ branch, test, baseline }) => {
    const harness = figure(report, test);
    const transaction = figure(report, baseline);
    return {
      branch,
      harness,
      transaction,
      script: {
        memory: harness.memory - transaction.memory,
        steps: harness.steps - transaction.steps,
      },
    };
  });

/** The branches whose upper bound is above the limit: the signed shapes have one, the merges are only published. */
export const aboveCeiling = (
  costs: BranchCost[],
  limit: Cost = ceiling,
): string[] =>
  costs
    .filter((c) => c.branch.startsWith("signed"))
    .filter(
      (c) => c.harness.memory > limit.memory || c.harness.steps > limit.steps,
    )
    .map((c) => c.branch);
