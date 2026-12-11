# Functions

- `httpTransport(base: string, token?: string): Transport` — every request it
  sends carries `Authorization: Bearer <token>` when `token` is given, and no
  `Authorization` header otherwise.
