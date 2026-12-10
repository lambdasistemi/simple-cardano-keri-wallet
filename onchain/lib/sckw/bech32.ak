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

/// The payload as five-bit words, the last word padded with zero bits, in front of `rest`.
fn payload_words(payload: ByteArray, rest: List<Int>) -> List<Int> {
  let length = bytearray.length(payload)
  let groups = length / 5
  let left = length % 5
  let tail = if left == 0 {
    rest
  } else {
    let bits = left * 8
    let count = ( bits + 4 ) / 5
    let value = bytearray.to_int_big_endian(bytearray.drop(payload, groups * 5))
    words_of(value * power_of_two(count * 5 - bits), count, rest)
  }
  group_words(payload, groups, tail)
}

// The checksum state is six symbols carried as arguments, not as a record: a record is a data value, and
// reading and building one for every word costs more than the whole rest of the encoding.
fn run(
  words: List<Int>,
  a: Int,
  b: Int,
  c: Int,
  d: Int,
  e: Int,
  f: Int,
) -> List<Int> {
  when words is {
    [] -> [a, b, c, d, e, xor(f, 1)]
    [word, ..rest] ->
      run(
        rest,
        xor(b, generator(a, 0)),
        xor(c, generator(a, 1)),
        xor(d, generator(a, 2)),
        xor(e, generator(a, 3)),
        xor(f, generator(a, 4)),
        xor(word, generator(a, 5)),
      )
  }
}

// The characters of the first `count` words, in order: each is put in front of the characters that follow it.
fn text_of(words: List<Int>, count: Int) -> ByteArray {
  if count == 0 {
    #""
  } else {
    expect [word, ..rest] = words
    bytearray.push(text_of(rest, count - 1), bytearray.at(charset, word))
  }
}

/// The bech32 text of the payload under the prefix of the network: `addr` on mainnet, `addr_test` elsewhere.
pub fn encode(network: Int, payload: ByteArray) -> ByteArray {
  let length = ( bytearray.length(payload) * 8 + 4 ) / 5
  let words = payload_words(payload, [0, 0, 0, 0, 0, 0])
  let state = if network == 1 {
    bech32_tables.mainnet_state
  } else {
    bech32_tables.testnet_state
  }
  let checksum = run(
    words,
    bytearray.at(state, 0),
    bytearray.at(state, 1),
    bytearray.at(state, 2),
    bytearray.at(state, 3),
    bytearray.at(state, 4),
    bytearray.at(state, 5),
  )
  bytearray.concat(
    if network == 1 {
      "addr1"
    } else {
      "addr_test1"
    },
    bytearray.concat(text_of(words, length), text_of(checksum, 6)),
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
    Some(bytes) -> Some(encode(network, bytes))
    None -> None
  }
}
