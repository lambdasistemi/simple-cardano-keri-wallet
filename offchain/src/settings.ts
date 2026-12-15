import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Parsed } from "./options.js";
import { settings } from "./options.js";
import type { StakePart, WalletParameters } from "./layouts/wallet-address.js";
import { walletAddress } from "./layouts/wallet-address.js";
import { Refusal } from "./refusal.js";
import type { WalletContext } from "./transactions.js";

export type Resolved = {
  koiosUrl: string;
  networkMagic: number;
  wallet: WalletContext;
  /** The Koios token, when the setting is given: its file's content without surrounding white space, which has the shape of a token. */
  koiosToken?: string;
  /** The vault file, when the command needs one. */
  vault?: string;
};

const readText = (file: string, what: string): string => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    throw new Refusal(`${what} ${file} cannot be read`);
  }
};

type JsonSource = (key: string) => string | undefined;

/**
 * The object a text holds, and for each of its members the literal that JSON keeps for it: the parser itself says which text it read the kept
 * value from, whatever the spelling of the key or the number of times it is written, so a value is judged by the text it was read from.
 */
const parseJsonObject = (
  text: string,
  file: string,
  what: string,
): { object: Record<string, unknown>; source: JsonSource } => {
  const read: { holder: unknown; key: string; source: string | undefined }[] =
    [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(text, function (
      this: unknown,
      key: string,
      value: unknown,
      context?: { source?: string },
    ) {
      read.push({ holder: this, key, source: context?.source });
      return value;
    } as Parameters<typeof JSON.parse>[1]);
  } catch {
    throw new Refusal(`${what} ${file} is not JSON`);
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed))
    throw new Refusal(`${what} ${file} is not one JSON object`);
  return {
    object: parsed as Record<string, unknown>,
    source: (key) =>
      read.find((r) => r.holder === parsed && r.key === key)?.source,
  };
};

const readJsonObject = (file: string, what: string): Record<string, unknown> =>
  parseJsonObject(readText(file, what), file, what).object;

/** What stands in place of the token in text sckw writes. */
const removed = "[token removed]";

/** The text with the token, if there is one, taken out of it. */
export const removeToken = (text: string, token: string | undefined): string =>
  token === undefined ? text : text.replaceAll(token, removed);

/**
 * The token of a file: read, trimmed and checked to have the shape Singular accepts, at least 32 characters of letters,
 * digits and `-._~+/`, then optional `=` padding, and one character that is not a hexadecimal digit. A refusal names the
 * file and the reason and never quotes the content.
 */
const readToken = (file: string): string => {
  const what = `the Koios token file ${file}`;
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    throw new Refusal(`${what} cannot be read`);
  }
  const token = text.trim();
  if (token === "") throw new Refusal(`${what} is empty`);
  if (token.length < 32)
    throw new Refusal(`${what} holds a token shorter than 32 characters`);
  if (!/^[A-Za-z0-9\-._~+/]+=*$/.test(token))
    throw new Refusal(
      `${what} holds a token with a character other than letters, digits and -._~+/ (and = padding at its end)`,
    );
  if (/^[0-9a-fA-F]+$/.test(token))
    throw new Refusal(
      `${what} holds a token of hexadecimal digits only: it needs a character that is not one`,
    );
  return token;
};

const hex28 = /^[0-9a-f]{56}$/;

const walletKeys = [
  "identifier",
  "state-policy",
  "seed",
  "checkpoint-credential",
  "window-milliseconds",
  "application-policy",
  "attestation-policy",
  "attestation-window-minutes",
  "stake-key",
  "stake-script",
];

export const walletFile = (
  file: string,
  network: 0 | 1,
): { parameters: WalletParameters; stake?: StakePart } => {
  // one reading of the file serves the object and the literals checked below, and the parser says which text each kept value came from
  const fileText = readText(file, "the wallet settings file");
  const { object: content, source } = parseJsonObject(
    fileText,
    file,
    "the wallet settings file",
  );
  for (const key of Object.keys(content))
    if (!walletKeys.includes(key))
      throw new Refusal(`${file} has a key sckw does not read: "${key}"`);
  const need = (key: string): unknown => {
    if (
      content[key] === undefined ||
      content[key] === null ||
      content[key] === ""
    )
      throw new Refusal(`${file} lacks "${key}"`);
    return content[key];
  };
  const text = (key: string): string => {
    const value = need(key);
    if (typeof value !== "string")
      throw new Refusal(`${file}: "${key}" must be text`);
    return value;
  };
  const seed = /^([0-9a-f]{64})#(\d+)$/.exec(text("seed"));
  if (!seed)
    throw new Refusal(
      `${file}: "seed" is a transaction id in hexadecimal, a #, and an output index`,
    );
  const window = need("window-milliseconds");
  if (typeof window !== "number" || !Number.isSafeInteger(window) || window < 0)
    throw new Refusal(
      `${file}: "window-milliseconds" is a whole number, zero or more`,
    );
  const minutes = need("attestation-window-minutes");
  // JSON.parse rounds a literal such as 0.99999999999999999 to the number 1: the window is judged on the literal the file holds
  const literal = source("attestation-window-minutes");
  if (
    typeof minutes !== "number" ||
    !Number.isSafeInteger(minutes) ||
    minutes < 1 ||
    !/^[0-9]+$/.test(literal ?? "")
  )
    throw new Refusal(
      `${file}: "attestation-window-minutes" is a whole number of minutes, one or more`,
    );
  for (const key of [
    "state-policy",
    "checkpoint-credential",
    "application-policy",
    "attestation-policy",
  ])
    if (!hex28.test(text(key)))
      throw new Refusal(
        `${file}: "${key}" is 28 bytes in lowercase hexadecimal`,
      );
  let stake: StakePart | undefined;
  for (const [key, kind] of [
    ["stake-key", "key"],
    ["stake-script", "script"],
  ] as const)
    if (content[key] !== undefined) {
      if (stake)
        throw new Refusal(`${file} names both "stake-key" and "stake-script"`);
      if (!hex28.test(text(key)))
        throw new Refusal(
          `${file}: "${key}" is 28 bytes in lowercase hexadecimal`,
        );
      stake = { kind, hash: text(key) };
    }
  return {
    parameters: {
      network,
      statePolicy: text("state-policy"),
      seed: { transactionId: seed[1]!, index: Number(seed[2]) },
      identifier: text("identifier"),
      checkpointCredential: text("checkpoint-credential"),
      windowMilliseconds: window,
      applicationPolicy: text("application-policy"),
      attestationPolicy: text("attestation-policy"),
      attestationWindowMinutes: minutes,
    },
    ...(stake ? { stake } : {}),
  };
};

/** Where each setting comes from: the flag, then the variable, then `singular.json`. */
export const resolveSettings = (
  parsed: Parsed,
  env: NodeJS.ProcessEnv,
  cwd: string,
  needs: { vault: boolean },
): Resolved => {
  const flag = (name: string): string | undefined => parsed.values.get(name);
  const setting = (name: string) => settings.find((s) => s.flag === name)!;

  const configPath = flag("--config") ?? env.SINGULAR_CONFIG;
  const defaultConfig = resolve(cwd, "singular.json");
  const configFile =
    configPath !== undefined
      ? resolve(cwd, configPath)
      : existsSync(defaultConfig)
        ? defaultConfig
        : undefined;
  const config = configFile
    ? readJsonObject(configFile, "the settings file")
    : {};
  for (const key of Object.keys(config))
    if (/pass/i.test(key))
      throw new Refusal(
        `${configFile} names a passphrase ("${key}"): remove it; the passphrase is typed when asked, or read from the descriptor --passphrase-fd names`,
      );

  const fromAnywhere = (name: string): string | undefined => {
    const s = setting(name);
    const value =
      flag(name) ??
      (s.variable ? env[s.variable] : undefined) ??
      (s.key ? config[s.key] : undefined);
    return value === undefined || value === null || value === ""
      ? undefined
      : String(value);
  };
  const missing = (name: string, what: string): never => {
    const s = setting(name);
    const ways = [`--${name.slice(2)} ${s.metavar}`];
    if (s.variable) ways.push(`the variable ${s.variable}`);
    if (s.key) ways.push(`the key "${s.key}" of singular.json`);
    throw new Refusal(
      `no ${what}: give ${ways.join(", ")}`.replace(/, ([^,]*)$/, " or $1"),
    );
  };

  const koiosUrl =
    fromAnywhere("--koios-url") ?? missing("--koios-url", "chain address");
  const magicText =
    fromAnywhere("--network-magic") ?? missing("--network-magic", "network");
  const networkMagic = Number(magicText);
  if (!Number.isInteger(networkMagic) || networkMagic < 0)
    throw new Refusal(`the network magic ${magicText} is not a whole number`);
  const network: 0 | 1 = networkMagic === 764824073 ? 1 : 0;

  const tokenFile = fromAnywhere("--koios-token-file");
  const koiosToken =
    tokenFile !== undefined ? readToken(resolve(cwd, tokenFile)) : undefined;

  const walletPath = flag("--wallet") ?? env.SCKW_WALLET;
  const defaultWallet = resolve(cwd, "sckw.json");
  const walletFilePath =
    walletPath !== undefined
      ? resolve(cwd, walletPath)
      : existsSync(defaultWallet)
        ? defaultWallet
        : undefined;
  if (walletFilePath === undefined)
    throw new Refusal(
      "no wallet settings: give --wallet FILE, the variable SCKW_WALLET or a file sckw.json in this folder",
    );
  const { parameters, stake } = walletFile(walletFilePath, network);

  const blueprintPath = flag("--blueprint") ?? env.SCKW_BLUEPRINT;
  if (!blueprintPath)
    throw new Refusal(
      "no compiled script: give --blueprint FILE or the variable SCKW_BLUEPRINT",
    );
  const blueprint = readJsonObject(
    resolve(cwd, blueprintPath),
    "the blueprint",
  ) as {
    validators?: { title: string; compiledCode: string }[];
  };
  const compiledCode = blueprint.validators?.find(
    (v) => v.title === "wallet.wallet.spend",
  )?.compiledCode;
  if (!compiledCode)
    throw new Refusal(
      `the blueprint ${blueprintPath} holds no wallet.wallet.spend validator`,
    );

  const vault = needs.vault
    ? (fromAnywhere("--vault") ?? missing("--vault", "vault"))
    : undefined;
  return {
    koiosUrl,
    networkMagic,
    ...(koiosToken !== undefined ? { koiosToken } : {}),
    wallet: {
      parameters,
      ...(stake ? { stake } : {}),
      compiledCode,
      address: walletAddress(compiledCode, parameters, stake).address,
    },
    ...(vault !== undefined ? { vault: resolve(cwd, vault) } : {}),
  };
};
