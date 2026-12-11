# Functions

New or changed signatures only.

- `frameStream(stream: Uint8Array): FramedMessage[]` — throws a refusal of
  reason `unframeable-stream` naming the offset.
- `selectKel(messages: FramedMessage[], identifier: string): Uint8Array` —
  throws a refusal of reason `no-inception`, `delegated` or
  `out-of-sequence`.
- `identifierOfOobi(url: string): string` — the identifier the URL names.
- `runKel(options: { fetch: (url: string) => Promise<Uint8Array>; openLink?: OpenLink; oobi?: string; out: string; timeoutSeconds: number }): Promise<void>`
- `WalletApi.experimental.getKeriIdentifier(): Promise<{ id: string; oobi?: string }>` (changed)
