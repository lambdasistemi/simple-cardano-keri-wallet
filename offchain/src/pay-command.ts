import type { Chain } from "./chain/chain.js";
import { cip45Approver } from "./approval.js";
import { pay } from "./pay.js";
import { Refusal } from "./refusal.js";
import type { WalletContext } from "./transactions.js";
import type { Vault } from "./vault.js";

export type PayCommand = {
  chain: Chain;
  vault: Vault;
  wallet: WalletContext;
  networkMagic: number;
  to: string;
  amount: string;
  timeoutSeconds: number;
};

const explorers: Record<number, string> = {
  1: "https://preprod.cexplorer.io/tx/",
  2: "https://preview.cexplorer.io/tx/",
  764824073: "https://cexplorer.io/tx/",
};

export const runPay = async (command: PayCommand): Promise<void> => {
  if (!/^[0-9]+$/.test(command.amount))
    throw new Refusal(
      `--amount ${command.amount} is not a whole number of lovelace`,
    );
  if (!Number.isFinite(command.timeoutSeconds) || command.timeoutSeconds <= 0)
    throw new Refusal("--timeout is a number of seconds, more than zero");
  const report = (line: string) => process.stdout.write(`${line}\n`);
  const link = (id: string) =>
    explorers[command.networkMagic]
      ? ` (${explorers[command.networkMagic]}${id})`
      : "";
  const result = await pay(
    {
      chain: command.chain,
      vault: command.vault,
      wallet: command.wallet,
      report,
      ...(explorers[command.networkMagic]
        ? {
            explorer: (id: string) => `${explorers[command.networkMagic]}${id}`,
          }
        : {}),
      approver: cip45Approver({
        identifier: command.wallet.parameters.identifier,
        timeoutSeconds: command.timeoutSeconds,
        report,
      }),
    },
    { to: command.to, amount: BigInt(command.amount) },
  );
  for (const id of result.merges) report(`merge transaction: ${id}${link(id)}`);
  report(`transaction id: ${result.transactionId}`);
  if (explorers[command.networkMagic])
    report(
      `explorer: ${explorers[command.networkMagic]}${result.transactionId}`,
    );
};
