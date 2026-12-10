//// The bech32 text of an address, as the signed text names the destination.
////
//// The checksum state is six five-bit symbols. The exclusive or of two symbols and the generator symbols are
//// read from tables written by the layout code (`bech32_tables`), because the script has no integer
//// exclusive or.

use aiken/primitive/bytearray
use cardano/address.{Address, Credential, Inline, Script, VerificationKey}
use sckw/bech32_tables

const charset: ByteArray = "qpzry9x8gf2tvdw0s3jn54khce6mua7l"

fn xor(a: Int, b: Int) -> Int {
  bytearray.at(bech32_tables.xor, a * 32 + b)
}

fn generator(top: Int, symbol: Int) -> Int {
  bytearray.at(bech32_tables.generator, top * 6 + symbol)
}

// Five-bit words of `value`, `count` of them, the most significant first, in front of `rest`.
fn words_of(value: Int, count: Int, rest: List<Int>) -> List<Int> {
  if count == 0 {
    rest
  } else {
    words_of(value / 32, count - 1, [value % 32, ..rest])
  }
}

// The words of whole groups of five bytes, taken from the last group to the first.
fn group_words(payload: ByteArray, groups: Int, rest: List<Int>) -> List<Int> {
  if groups == 0 {
    rest
  } else {
    let value = bytearray.to_int_big_endian(
      bytearray.slice(payload, ( groups - 1 ) * 5, groups * 5 - 1),
    )
    group_words(payload, groups - 1, words_of(value, 8, rest))
  }
}

fn power_of_two(exponent: Int) -> Int {
  when exponent is {
    0 -> 1
    1 -> 2
    2 -> 4
    3 -> 8
    _ -> 16
  }
}

/// The payload as five-bit words, the last word padded with zero bits.
fn payload_words(payload: ByteArray) -> List<Int> {
  let length = bytearray.length(payload)
  let groups = length / 5
  let left = length % 5
  let tail = if left == 0 {
    []
  } else {
    let bits = left * 8
    let count = ( bits + 4 ) / 5
    let value = bytearray.to_int_big_endian(bytearray.drop(payload, groups * 5))
    words_of(value * power_of_two(count * 5 - bits), count, [])
  }
  group_words(payload, groups, tail)
}

type State {
  a: Int,
  b: Int,
  c: Int,
  d: Int,
  e: Int,
  f: Int,
}

fn step(s: State, word: Int) -> State {
  State {
    a: xor(s.b, generator(s.a, 0)),
    b: xor(s.c, generator(s.a, 1)),
    c: xor(s.d, generator(s.a, 2)),
    d: xor(s.e, generator(s.a, 3)),
    e: xor(s.f, generator(s.a, 4)),
    f: xor(word, generator(s.a, 5)),
  }
}

fn run(s: State, words: List<Int>) -> State {
  when words is {
    [] -> s
    [word, ..rest] -> run(step(s, word), rest)
  }
}

// The prefix as the checksum reads it: the high bits of each byte, a zero, the low bits of each byte.
fn prefix_words(prefix: ByteArray) -> List<Int> {
  let high = bytearray.foldr(
    prefix,
    [0],
    fn(byte, rest) { [byte / 32, ..rest] },
  )
  let low = bytearray.foldr(prefix, [], fn(byte, rest) { [byte % 32, ..rest] })
  splice(high, low)
}

fn splice(front: List<Int>, back: List<Int>) -> List<Int> {
  when front is {
    [] -> back
    [word, ..rest] -> [word, ..splice(rest, back)]
  }
}

// The characters of the words, in order: each is put in front of the characters that follow it.
fn text_of(words: List<Int>) -> ByteArray {
  when words is {
    [] -> #""
    [word, ..rest] -> bytearray.push(text_of(rest), bytearray.at(charset, word))
  }
}

/// The bech32 text of the payload under the prefix.
pub fn encode(prefix: ByteArray, payload: ByteArray) -> ByteArray {
  let words = payload_words(payload)
  let end = run(
    run(State { a: 0, b: 0, c: 0, d: 0, e: 0, f: 1 }, prefix_words(prefix)),
    splice(words, [0, 0, 0, 0, 0, 0]),
  )
  let checksum = [end.a, end.b, end.c, end.d, end.e, xor(end.f, 1)]
  bytearray.concat(
    prefix,
    bytearray.concat("1", text_of(splice(words, checksum))),
  )
}

fn kind(credential: Credential) -> (Int, ByteArray) {
  when credential is {
    VerificationKey(hash) -> (0, hash)
    Script(hash) -> (1, hash)
  }
}

/// The bytes of a Shelley address: the header byte (type and network), the payment hash and the stake hash
/// if any. A pointer stake part has no bytes here.
pub fn address_bytes(network: Int, address: Address) -> Option<ByteArray> {
  let (payment_script, payment) = kind(address.payment_credential)
  when address.stake_credential is {
    None ->
      Some(
        bytearray.concat(
          bytearray.push(#"", 96 + payment_script * 16 + network),
          payment,
        ),
      )
    Some(Inline(stake_credential)) -> {
      let (stake_script, stake) = kind(stake_credential)
      Some(
        bytearray.concat(
          bytearray.push(#"", payment_script * 16 + stake_script * 32 + network),
          bytearray.concat(payment, stake),
        ),
      )
    }
    _ -> None
  }
}

/// The text of an address on the network: `addr` on mainnet, `addr_test` elsewhere.
pub fn address_text(network: Int, address: Address) -> Option<ByteArray> {
  when address_bytes(network, address) is {
    Some(bytes) ->
      Some(
        encode(
          if network == 1 {
            "addr"
          } else {
            "addr_test"
          },
          bytes,
        ),
      )
    None -> None
  }
}
