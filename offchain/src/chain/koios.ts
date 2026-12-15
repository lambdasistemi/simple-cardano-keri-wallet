import { Refusal } from "../refusal.js";
import type {
  Chain,
  ChainOutput,
  ChainParameters,
  Evaluation,
  Tip,
} from "./chain.js";
import type { Transport } from "./transport.js";

type KoiosOutput = {
  tx_hash: string;
  tx_index: number;
  address: string;
  value: string;
  asset_list?:
    | { policy_id: string; asset_name: string | null; quantity: string }[]
    | null;
  datum_hash?: string | null;
  inline_datum?: { bytes: string | null } | null;
  reference_script?: { bytes: string; type: string } | null;
};

const output = (o: KoiosOutput): ChainOutput => ({
  reference: { transactionId: o.tx_hash, index: o.tx_index },
  address: o.address,
  lovelace: BigInt(o.value),
  assets: (o.asset_list ?? []).map((a) => ({
    policy: a.policy_id,
    name: a.asset_name ?? "",
    quantity: BigInt(a.quantity),
  })),
  ...(o.inline_datum?.bytes ? { datum: o.inline_datum.bytes } : {}),
  ...(o.datum_hash && !o.inline_datum?.bytes
    ? { datumHash: o.datum_hash }
    : {}),
  ...(o.reference_script
    ? {
        referenceScript: {
          language: o.reference_script.type,
          bytes: o.reference_script.bytes,
        },
      }
    : {}),
});

/**
 * The chain, read and written through a Koios provider reached by `transport`. What the provider answered and is reported
 * as text, in a refusal or the reason of a failed evaluation, goes through `scrub` first; what is decoded is left as it is.
 */
export const koios = (
  transport: Transport,
  scrub: (text: string) => string = (text) => text,
): Chain => {
  const ask = async (
    method: "GET" | "POST",
    path: string,
    body?: unknown,
    binary = false,
  ): Promise<unknown> => {
    const response = await transport({
      method,
      path,
      ...(body === undefined ? {} : { body }),
      ...(binary ? { binary } : {}),
    });
    if (response.status < 200 || response.status >= 300)
      throw new Refusal(
        `the chain provider answered ${response.status} to ${path}: ${scrub(
          String(
            typeof response.body === "string"
              ? response.body
              : JSON.stringify(response.body),
          ),
        ).slice(0, 200)}`,
      );
    return response.body;
  };

  return {
    async tip(): Promise<Tip> {
      const [tip] = (await ask("GET", "/tip")) as {
        abs_slot: number;
        block_time: number;
      }[];
      if (!tip) throw new Refusal("the chain provider returned no tip");
      return { slot: tip.abs_slot, timeMilliseconds: tip.block_time * 1000 };
    },

    async parameters(): Promise<ChainParameters> {
      const [p] = (await ask(
        "GET",
        "/epoch_params?limit=1&order=epoch_no.desc",
      )) as any[];
      if (!p)
        throw new Refusal("the chain provider returned no protocol parameters");
      return {
        epoch: p.epoch_no,
        minFeeA: BigInt(p.min_fee_a),
        minFeeB: BigInt(p.min_fee_b),
        maxTransactionSize: p.max_tx_size,
        coinsPerUtxoByte: BigInt(p.coins_per_utxo_size),
        priceMemory: p.price_mem,
        priceSteps: p.price_step,
        collateralPercent: p.collateral_percent,
        maxExecutionMemory: BigInt(p.max_tx_ex_mem),
        maxExecutionSteps: BigInt(p.max_tx_ex_steps),
        maxValueSize: p.max_val_size,
        refScriptFeePerByte: p.min_fee_ref_script_cost_per_byte,
        plutusV3CostModel: p.cost_models.PlutusV3,
      };
    },

    async outputsAt(address) {
      const rows = (await ask("POST", "/address_utxos", {
        _addresses: [address],
        _extended: true,
      })) as KoiosOutput[];
      return rows.map(output);
    },

    async holdersOf(policy, name) {
      const rows = (await ask("POST", "/asset_utxos", {
        _asset_list: [[policy, name]],
        _extended: true,
      })) as KoiosOutput[];
      return rows.map(output);
    },

    async holdersOfPolicy(policy) {
      const names = (await ask(
        "GET",
        `/policy_asset_list?_asset_policy=${policy}`,
      )) as { asset_name: string | null }[];
      if (names.length === 0) return [];
      const rows = (await ask("POST", "/asset_utxos", {
        _asset_list: names.map((n) => [policy, n.asset_name ?? ""]),
        _extended: true,
      })) as KoiosOutput[];
      return rows.map(output);
    },

    async evaluate(transactionHex): Promise<Evaluation> {
      const body = (await ask("POST", "/ogmios", {
        jsonrpc: "2.0",
        method: "evaluateTransaction",
        params: { transaction: { cbor: transactionHex } },
        id: 1,
      })) as any;
      if (body.error) {
        const detail = body.error.data
          ? ` ${JSON.stringify(body.error.data)}`
          : "";
        return { ok: false, reason: scrub(`${body.error.message}${detail}`) };
      }
      return {
        ok: true,
        budgets: (body.result as any[]).map((r) => ({
          index: r.validator.index,
          memory: BigInt(r.budget.memory),
          steps: BigInt(r.budget.cpu),
        })),
      };
    },

    async submit(transactionHex) {
      const id = await ask("POST", "/submittx", transactionHex, true);
      return String(id).replace(/"/g, "");
    },

    async confirmations(transactionId) {
      const rows = (await ask("POST", "/tx_status", {
        _tx_hashes: [transactionId],
      })) as { num_confirmations: number | null }[];
      return rows[0]?.num_confirmations ?? 0;
    },
  };
};
