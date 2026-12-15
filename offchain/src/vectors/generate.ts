import { bech32Decode, bech32Encode } from "../layouts/bech32.js";
import { hex, utf8 } from "../layouts/bytes.js";
import { encodeKey } from "../layouts/cesr.js";
import { encodePlutusData } from "../layouts/plutus-data.js";
import { redeemer } from "../layouts/redeemer.js";
import { domain, signedText } from "../layouts/signed-text.js";
import {
  parametersData,
  walletAddress,
  type StakePart,
  type WalletParameters,
} from "../layouts/wallet-address.js";
import { branchCosts, ceiling, type Report } from "./cost.js";
import { testSigner } from "./signer.js";

/** File name to its exact content: what the generator writes and the check compares. */
export type VectorFiles = Record<string, string>;

const render = (value: unknown): string =>
  `${JSON.stringify(value, null, 2)}\n`;

const signer = testSigner(1);
const otherSigner = testSigner(2);

const transactionId = (byte: number): string =>
  byte.toString(16).padStart(2, "0").repeat(32);

// ---------------------------------------------------------------------------------- signed text

type SpendCase = {
  id: string;
  network: 0 | 1;
  spent: { transactionId: string; index: number };
  destination: { header: number; payment: string; stake?: string };
  paymentLovelace: bigint;
  changeLovelace?: bigint;
};

const destinationText = (
  network: 0 | 1,
  header: number,
  payment: string,
  stake?: string,
): string =>
  bech32EncodeBytes(
    network,
    Uint8Array.from([
      header | network,
      ...Buffer.from(payment + (stake ?? ""), "hex"),
    ]),
  );

const bech32EncodeBytes = (network: 0 | 1, bytes: Uint8Array): string =>
  bech32Encode(network === 0 ? "addr_test" : "addr", bytes);

const spendCases: SpendCase[] = [
  {
    id: "enterprise-key-payment-with-change",
    network: 0,
    spent: { transactionId: transactionId(0xab), index: 3 },
    destination: { header: 0x60, payment: "11".repeat(28) },
    paymentLovelace: 1_000_000n,
    changeLovelace: 2_500_000n,
  },
  {
    id: "enterprise-script-payment-without-change",
    network: 0,
    spent: { transactionId: transactionId(0x01), index: 0 },
    destination: { header: 0x70, payment: "22".repeat(28) },
    paymentLovelace: 5_000_000n,
  },
  {
    id: "base-key-key-payment",
    network: 0,
    spent: { transactionId: transactionId(0xfe), index: 17 },
    destination: {
      header: 0x00,
      payment: "33".repeat(28),
      stake: "44".repeat(28),
    },
    paymentLovelace: 2_000_000n,
    changeLovelace: 1_234_567n,
  },
  {
    id: "base-script-key-payment",
    network: 0,
    spent: { transactionId: transactionId(0x5a), index: 1 },
    destination: {
      header: 0x10,
      payment: "55".repeat(28),
      stake: "66".repeat(28),
    },
    paymentLovelace: 3_000_000n,
    changeLovelace: 1_000_000n,
  },
  {
    id: "base-key-script-payment",
    network: 0,
    spent: { transactionId: transactionId(0x7e), index: 255 },
    destination: {
      header: 0x20,
      payment: "77".repeat(28),
      stake: "88".repeat(28),
    },
    paymentLovelace: 1_500_000n,
    changeLovelace: 1_500_000n,
  },
  {
    id: "base-script-script-payment",
    network: 0,
    spent: { transactionId: transactionId(0x99), index: 4_294_967_295 },
    destination: {
      header: 0x30,
      payment: "99".repeat(28),
      stake: "aa".repeat(28),
    },
    paymentLovelace: 10_000_000n,
    changeLovelace: 989_000_000n,
  },
  {
    id: "payment-to-the-wallet-itself",
    network: 0,
    spent: { transactionId: transactionId(0x33), index: 2 },
    destination: { header: 0x70, payment: "77".repeat(28) },
    paymentLovelace: 2_000_000n,
    changeLovelace: 2_000_000n,
  },
  {
    id: "mainnet-large-payment",
    network: 1,
    spent: { transactionId: transactionId(0xc3), index: 12 },
    destination: { header: 0x60, payment: "bb".repeat(28) },
    paymentLovelace: 45_000_000_000_000_000n,
    changeLovelace: 1n,
  },
  {
    id: "mainnet-base-address",
    network: 1,
    spent: { transactionId: transactionId(0x0f), index: 9 },
    destination: {
      header: 0x00,
      payment: "cc".repeat(28),
      stake: "dd".repeat(28),
    },
    paymentLovelace: 123_456_789n,
  },
];

// A pointer is three variable-length numbers: seven bits per byte, the high byte first, the high bit set while more follow.
const pointerBytes = (...numbers: number[]): number[] =>
  numbers.flatMap((n) => {
    const groups = [n & 127];
    for (let rest = n >>> 7; rest > 0; rest >>>= 7)
      groups.unshift((rest & 127) | 128);
    return groups;
  });

const refusedDestinations = [
  {
    id: "key-payment-pointer-stake",
    network: 0 as const,
    header: 0x40,
    payment: "11".repeat(28),
    pointer: [2498243, 27, 3],
  },
  {
    id: "script-payment-pointer-stake",
    network: 0 as const,
    header: 0x50,
    payment: "22".repeat(28),
    pointer: [1, 0, 0],
  },
  {
    id: "mainnet-key-payment-pointer-stake",
    network: 1 as const,
    header: 0x40,
    payment: "33".repeat(28),
    pointer: [300, 70000, 128],
  },
].map((r) => {
  const bytes = Uint8Array.from([
    r.header | r.network,
    ...Buffer.from(r.payment, "hex"),
    ...pointerBytes(...r.pointer),
  ]);
  return {
    id: r.id,
    network: r.network,
    address: bech32EncodeBytes(r.network, bytes),
    addressBytes: hex(bytes),
    pointer: {
      slot: r.pointer[0]!,
      transactionIndex: r.pointer[1]!,
      certificateIndex: r.pointer[2]!,
    },
  };
});

const signedTextVectors = (): string => {
  const vectors = spendCases.map((c) => {
    const paymentAddress = destinationText(
      c.network,
      c.destination.header,
      c.destination.payment,
      c.destination.stake,
    );
    const text = signedText({
      spent: c.spent,
      paymentAddress,
      paymentLovelace: c.paymentLovelace,
      ...(c.changeLovelace === undefined
        ? {}
        : { changeLovelace: c.changeLovelace }),
    });
    const altered = Uint8Array.from(text);
    const flip = Buffer.from(text).indexOf(utf8("unlock/1")) + "unlock/".length;
    altered[flip] = altered[flip]! ^ 1;
    return {
      id: c.id,
      network: c.network,
      spent: { transactionId: c.spent.transactionId, index: c.spent.index },
      payment: {
        lovelace: c.paymentLovelace.toString(),
        address: paymentAddress,
        addressBytes: hex(bech32Decode(paymentAddress).bytes),
      },
      change:
        c.changeLovelace === undefined ? null : c.changeLovelace.toString(),
      text: Buffer.from(text).toString("utf8"),
      textHex: hex(text),
      signature: hex(signer.sign(text)),
      alteredTextHex: hex(altered),
      signatureOfAlteredText: hex(signer.sign(altered)),
      signatureByOtherKey: hex(otherSigner.sign(text)),
    };
  });
  return render({
    layout: "signed-text",
    version: 1,
    domain,
    signer: {
      publicKey: hex(signer.publicKey),
      cesr: encodeKey(signer.publicKey),
    },
    otherSigner: {
      publicKey: hex(otherSigner.publicKey),
      cesr: encodeKey(otherSigner.publicKey),
    },
    refusedDestinations,
    vectors,
  });
};

// ---------------------------------------------------------------------------------- redeemer

const redeemerVectors = (): string => {
  const signature = signer.sign(utf8("a signature to carry"));
  const forms = [
    {
      id: "signed-with-change",
      kind: "signed",
      signature,
      paymentIndex: 0,
      changeIndex: 1,
    },
    { id: "signed-without-change", kind: "signed", signature, paymentIndex: 2 },
    {
      id: "signed-high-positions",
      kind: "signed",
      signature,
      paymentIndex: 300,
      changeIndex: 70_000,
    },
    { id: "merge", kind: "merge" },
  ] as const;
  return render({
    layout: "redeemer",
    version: 1,
    vectors: forms.map((form) => ({
      id: form.id,
      kind: form.kind,
      ...(form.kind === "signed"
        ? {
            signature: hex(form.signature),
            paymentIndex: form.paymentIndex,
            ...("changeIndex" in form ? { changeIndex: form.changeIndex } : {}),
          }
        : {}),
      cbor: hex(encodePlutusData(redeemer(form))),
    })),
  });
};

// ---------------------------------------------------------------------------------- wallet address

/** The registry of the identity whose checkpoint and signed payload were recorded from a wallet app: the naming of its release is not the pinned one. */
const earlierRegistryParameters: WalletParameters = {
  network: 0,
  statePolicy: "7d80a4f24efd11171d8cbba9ad46cff79b444bd1316430bc00f0d57f",
  seed: {
    transactionId:
      "1cde4118536067ab99cf0e26da5c64b91133e5d4ed62ef55a247518a30991e77",
    index: 1,
  },
  identifier: "EK6IVeXOKVpbGSO0O_Hjr_8081aFR7ywmC3PSxuMSU-y",
  checkpointCredential: hex(
    bech32Decode(
      "addr_test1wqr8p58yegmkn77qmksy9k888yhkfrqj98gk4qt2mwvk6gsf03ks7",
    ).bytes.slice(1),
  ),
  windowMilliseconds: 300_000,
  applicationPolicy: "c1".repeat(28),
  attestationPolicy: "a7".repeat(28),
  attestationWindowMinutes: 15,
};

/** The wallet of the scripted run recorded on preprod: the registry, identity and attestation policy its fixtures come from. */
const preprodParameters: WalletParameters = {
  network: 0,
  statePolicy: "f2eda709c815f04752ac946de58c53fe40801a34cfff99c6614b687a",
  seed: {
    transactionId:
      "d4f344f3963600ba93b8f6bb21ee320624b66afb0ac5cfe60368e6caf14d3a7a",
    index: 1,
  },
  identifier: "EP7tnzTofh931R8R3IWW5xjGbttHdbfCFdsn9Wpk1Dj7",
  checkpointCredential:
    "13b7ccbe7e5c94994624600bf5c5acd4c9e9f5476dc48285eb1ce9b6",
  windowMilliseconds: 300000,
  applicationPolicy: "968722f33f6bfa65e33402e1a7342a96716813df128c0eb0fa641f5c",
  attestationPolicy: "ed40fe60b4437667784f3b56dd0681eb47595418c13b6dd9b659d3e6",
  attestationWindowMinutes: 15,
};

const addressCases: {
  id: string;
  parameters: WalletParameters;
  stake?: StakePart;
}[] = [
  { id: "preprod-without-stake-part", parameters: preprodParameters },
  { id: "preprod-earlier-registry", parameters: earlierRegistryParameters },
  {
    id: "preprod-with-stake-key",
    parameters: preprodParameters,
    stake: { kind: "key", hash: "5a".repeat(28) },
  },
  {
    id: "preprod-with-stake-script",
    parameters: preprodParameters,
    stake: { kind: "script", hash: "5b".repeat(28) },
  },
  {
    id: "preprod-without-window",
    parameters: { ...preprodParameters, windowMilliseconds: 0 },
  },
  {
    id: "preprod-one-minute-attestation-window",
    parameters: { ...preprodParameters, attestationWindowMinutes: 1 },
  },
  {
    id: "mainnet-other-registry",
    parameters: {
      network: 1,
      statePolicy: "00".repeat(27) + "01",
      seed: { transactionId: transactionId(0x42), index: 0 },
      identifier: `E${"A".repeat(43)}`,
      checkpointCredential: "ab".repeat(28),
      windowMilliseconds: 300_000,
      applicationPolicy: "c2".repeat(28),
      attestationPolicy: "a8".repeat(28),
      attestationWindowMinutes: 60,
    },
  },
];

const walletAddressVectors = (compiledCode: string): string =>
  render({
    layout: "wallet-address",
    version: 1,
    validator: "wallet.wallet.spend",
    vectors: addressCases.map((c) => ({
      id: c.id,
      parameters: {
        network: c.parameters.network,
        statePolicy: c.parameters.statePolicy,
        seed: c.parameters.seed,
        identifier: c.parameters.identifier,
        checkpointCredential: c.parameters.checkpointCredential,
        windowMilliseconds: c.parameters.windowMilliseconds,
        applicationPolicy: c.parameters.applicationPolicy,
        attestationPolicy: c.parameters.attestationPolicy,
        attestationWindowMinutes: c.parameters.attestationWindowMinutes,
      },
      parametersCbor: hex(encodePlutusData(parametersData(c.parameters))),
      stakePart: c.stake ?? null,
      ...walletAddress(compiledCode, c.parameters, c.stake),
    })),
  });

const signedTextExample = (): string => {
  const [first] = (JSON.parse(signedTextVectors()) as { vectors: unknown[] })
    .vectors;
  return render({
    layout: "signed-text",
    version: 1,
    note: "The first vector of signed-text-v1.json, with its signature of the text.",
    vector: first,
  });
};

const costVectors = (report: Report): string =>
  render({
    layout: "cost",
    version: 1,
    note: "Memory and steps of the script's branches. 'harness' is the whole test, an upper bound; 'script' is what the test costs beyond building the transaction.",
    ceiling,
    branches: branchCosts(report),
  });

/** Every published vector file, generated from the layout code, the compiled script and the cost report. */
export const generateVectors = (
  compiledCode: string,
  costReport: Report,
): VectorFiles => ({
  "signed-text-v1.json": signedTextVectors(),
  "signed-text-example-v1.json": signedTextExample(),
  "redeemer-v1.json": redeemerVectors(),
  "wallet-address-v1.json": walletAddressVectors(compiledCode),
  "cost-v1.json": costVectors(costReport),
});

/** The names of the files whose content differs, or that exist on one side only. */
export const differing = (
  committed: VectorFiles,
  generated: VectorFiles,
): string[] =>
  [...new Set([...Object.keys(committed), ...Object.keys(generated)])]
    .filter((name) => committed[name] !== generated[name])
    .sort();
