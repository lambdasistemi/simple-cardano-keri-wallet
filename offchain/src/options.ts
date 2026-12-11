//// The settings of the program, each declared once: its flag, its variable, its key in `singular.json`, its words.
//// Help, parsing and the lines that say what is missing all come from this table.

import { UsageError } from "./refusal.js";

export type Command = "balance" | "pay" | "kel";

export type Setting = {
  flag: string;
  metavar: string;
  /** The environment variable that gives it when the flag is absent. */
  variable?: string;
  /** The key of `singular.json` that gives it when neither the flag nor the variable does. */
  key?: string;
  description: string;
  default?: string;
  commands: Command[];
  /** Listed after the options of the normal route, with the words that say so. */
  required?: boolean;
};

export const settings: Setting[] = [
  {
    flag: "--to",
    metavar: "ADDRESS",
    description:
      "the destination address of the payment (a base or enterprise address of the wallet's network)",
    commands: ["pay"],
    required: true,
  },
  {
    flag: "--amount",
    metavar: "LOVELACE",
    description: "how much to pay, in lovelace, as a whole number",
    commands: ["pay"],
    required: true,
  },
  {
    flag: "--oobi",
    metavar: "URL",
    description:
      "the OOBI address of the identifier, whose answer holds its events; without it the wallet app gives it",
    commands: ["kel"],
  },
  {
    flag: "--out",
    metavar: "FILE",
    description:
      "where to write the key event log; nothing is written when the command refuses",
    commands: ["kel"],
    required: true,
  },
  {
    flag: "--vault",
    metavar: "FILE",
    variable: "SINGULAR_VAULT",
    key: "vault",
    description:
      "the Singular vault whose key pays the fee and stands as collateral",
    commands: ["pay"],
  },
  {
    flag: "--passphrase-fd",
    metavar: "N",
    description:
      "read the vault's passphrase, one line, from this open descriptor; without it the passphrase is typed at a prompt with the echo off",
    commands: ["pay"],
  },
  {
    flag: "--timeout",
    metavar: "SECONDS",
    description: "how long to wait for the wallet app",
    default: "600",
    commands: ["pay", "kel"],
  },
  {
    flag: "--koios-url",
    metavar: "URL",
    variable: "SINGULAR_KOIOS_URL",
    key: "koios-url",
    description:
      "the Koios API base address, for reads, evaluation and submission",
    commands: ["balance", "pay"],
  },
  {
    flag: "--koios-token-file",
    metavar: "FILE",
    variable: "SINGULAR_KOIOS_TOKEN_FILE",
    key: "koios-token-file",
    description:
      "the file that holds the Koios API token, sent as a bearer token with every request; without it no token is sent",
    commands: ["balance", "pay"],
  },
  {
    flag: "--network-magic",
    metavar: "N",
    variable: "SINGULAR_NETWORK_MAGIC",
    key: "network-magic",
    description:
      "the network: 1 for preprod, 2 for preview, 764824073 for mainnet",
    commands: ["balance", "pay"],
  },
  {
    flag: "--config",
    metavar: "FILE",
    variable: "SINGULAR_CONFIG",
    description: "the Singular settings file",
    default:
      "singular.json in the folder the command runs from, if there is one",
    commands: ["balance", "pay"],
  },
  {
    flag: "--wallet",
    metavar: "FILE",
    variable: "SCKW_WALLET",
    description:
      "the wallet settings file: identifier, state policy, seed, checkpoint credential, window",
    default: "sckw.json in the folder the command runs from",
    commands: ["balance", "pay"],
  },
  {
    flag: "--blueprint",
    metavar: "FILE",
    variable: "SCKW_BLUEPRINT",
    description:
      "the compiled script of the wallet (the packaged program sets it)",
    commands: ["balance", "pay"],
  },
];

export const commands: { name: Command; summary: string; example: string }[] = [
  {
    name: "balance",
    summary:
      "show the wallet address, its outputs, whether the identity's checkpoint allows a payment, and the chain tip it read",
    example: "sckw balance",
  },
  {
    name: "pay",
    summary:
      "pay from the wallet, approved by a signature from the identity's wallet app",
    example:
      "sckw pay --to addr_test1vzswt08580yuq89mf0zkgdy8g23ex25zaxuv0h68e4mmhxgs248vm --amount 5000000 --passphrase-fd 3 3<passphrase.txt",
  },
  {
    name: "kel",
    summary:
      "write an identifier's key event log from its OOBI address, in the file ckeri registry takes",
    example:
      "sckw kel --oobi http://127.0.0.1:3902/oobi/EK6IVeXOKVpbGSO0O_Hjr_8081aFR7ywmC3PSxuMSU-y/agent/EHKZ2H8mezWqQY8blGXzVfOTCZk-7HjhbhR89iT-bT21 --out kel.cesr",
  },
];

export type Parsed = {
  command?: Command;
  help: boolean;
  version: boolean;
  values: Map<string, string>;
};

const distance = (a: string, b: string): number => {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const above = row[j]!;
      row[j] = Math.min(
        row[j]! + 1,
        row[j - 1]! + 1,
        previous + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      previous = above;
    }
  }
  return row[b.length]!;
};

const nearest = (word: string, candidates: string[]): string | undefined => {
  const best = candidates
    .map((c) => ({ c, d: distance(word, c) }))
    .sort((x, y) => x.d - y.d)[0];
  return best && best.d <= Math.max(2, Math.floor(best.c.length / 2))
    ? best.c
    : undefined;
};

export const parseArguments = (args: string[]): Parsed => {
  const parsed: Parsed = { help: false, version: false, values: new Map() };
  let at = 0;
  const first = args[0];
  if (first !== undefined && !first.startsWith("-")) {
    const found = commands.find((c) => c.name === first);
    if (!found) {
      const guess = nearest(
        first,
        commands.map((c) => c.name),
      );
      throw new UsageError(
        `sckw: unknown command "${first}"${guess ? `; did you mean "${guess}"?` : ""}\nsee sckw --help for the commands`,
      );
    }
    parsed.command = found.name;
    at = 1;
  }
  const allowed = settings.filter(
    (s) => parsed.command !== undefined && s.commands.includes(parsed.command),
  );
  const where = parsed.command ? `sckw ${parsed.command}` : "sckw";
  for (; at < args.length; at++) {
    const arg = args[at]!;
    const [name, inline] =
      arg.startsWith("--") && arg.includes("=")
        ? [arg.slice(0, arg.indexOf("=")), arg.slice(arg.indexOf("=") + 1)]
        : [arg, undefined];
    if (name === "--help" || name === "-h") parsed.help = true;
    else if (name === "--version") parsed.version = true;
    else if (name === "--passphrase")
      throw new UsageError(
        `${where}: the passphrase is never taken as an argument: use --passphrase-fd N, or type it when asked\nsee ${where} --help`,
      );
    else {
      const setting = allowed.find((s) => s.flag === name);
      if (!setting) {
        const guess = nearest(
          name,
          allowed.map((s) => s.flag),
        );
        throw new UsageError(
          `${where}: unknown option ${name}${guess ? `; did you mean ${guess}?` : ""}\nsee ${where} --help`,
        );
      }
      const value = inline ?? args[++at];
      if (value === undefined)
        throw new UsageError(
          `${where}: ${name} needs a value (${setting.metavar})\nsee ${where} --help`,
        );
      parsed.values.set(setting.flag, value);
    }
  }
  if (parsed.command && !parsed.help && !parsed.version)
    for (const s of allowed.filter((x) => x.required))
      if (!parsed.values.has(s.flag))
        throw new UsageError(
          `${where}: missing ${s.flag} ${s.metavar}\nsee ${where} --help`,
        );
  return parsed;
};

export const identity = (version: string, commit: string): string =>
  `sckw ${version} (commit ${commit})`;

export const overview = (version: string, commit: string): string =>
  [
    identity(version, commit),
    "",
    "The simple Cardano KERI wallet: funds locked by a script that pays only on a signature",
    "from the current key of a KERI identity registered on Cardano.",
    "",
    "Usage: sckw COMMAND [OPTIONS]",
    "",
    "Commands:",
    ...commands.map((c) => `  ${c.name.padEnd(9)}${c.summary}`),
    "",
    "Options:",
    "  --version  print the version and the commit this build comes from",
    "  --help     print this text; `sckw COMMAND --help` describes one command",
    "",
    "Settings come from a flag, then a variable, then singular.json; the wallet's own",
    "settings are in sckw.json. Start with `sckw balance --help` or `sckw pay --help`.",
    "",
  ].join("\n");

export const commandHelp = (
  command: Command,
  version: string,
  commit: string,
): string => {
  const info = commands.find((c) => c.name === command)!;
  const mine = settings.filter((s) => s.commands.includes(command));
  const line = (s: Setting): string => {
    const head = `  ${s.flag} ${s.metavar}`;
    const tail = [
      s.description,
      s.variable ? `variable ${s.variable}` : undefined,
      s.key ? `key "${s.key}" of singular.json` : undefined,
      s.default ? `default: ${s.default}` : undefined,
    ].filter(Boolean);
    return `${head.padEnd(26)}${tail.join("; ")}`;
  };
  return [
    identity(version, commit),
    "",
    `Usage: sckw ${command} ${mine
      .filter((s) => s.required)
      .map((s) => `${s.flag} ${s.metavar}`)
      .join(" ")} [OPTIONS]`.replace("  ", " "),
    "",
    info.summary + ".",
    "",
    ...(mine.some((s) => s.required)
      ? ["Required:", ...mine.filter((s) => s.required).map(line), ""]
      : []),
    "Options:",
    ...mine.filter((s) => !s.required).map(line),
    "  --help                  print this text",
    "",
    ...(command === "pay"
      ? [
          "A payment first merges the ADA-only outputs of the wallet when there are several, then shows a",
          "QR code and a link for the wallet app, waits for its signature, checks it against the identity's",
          "current key, and only then builds, evaluates and submits the transaction.",
          "",
        ]
      : command === "kel"
        ? [
            "One request fetches the OOBI answer, which mixes the identifier's events with the agent's own identifiers and",
            "other records. Only the identifier's own inception, rotations and interactions are kept, byte for byte, with their",
            "signatures. Without --oobi a QR code and a link are shown for the wallet app, which gives the identifier and its OOBI.",
            "A delegated identifier, a gap in the sequence or an answer that cannot be read is refused and nothing is written.",
            "",
          ]
        : []),
    "Example:",
    `  ${info.example}`,
    "",
    "Exit status: 0 done; 1 refused, with the reason on one line; 2 the command line is wrong.",
    "",
  ].join("\n");
};
