//// The wallet's holding filter against the published verdicts of the pinned release.

use cardano_keri/consumer_corpus_vectors as corpus
use cardano_keri/consumer_table_interpretation.{eligible, verdict}
use sckw/conformance.{wallet_verdict}

test the_rows_the_release_accepts_are_accepted() {
  and {
    verdict(corpus.row_positive_anchor()),
    wallet_verdict(corpus.row_positive_anchor()),
    verdict(corpus.row_maturity_plus_one()),
    wallet_verdict(corpus.row_maturity_plus_one()),
    verdict(corpus.row_zero_w_birth()),
    wallet_verdict(corpus.row_zero_w_birth()),
  }
}

test the_row_one_instant_too_young_is_refused() {
  let row = corpus.row_maturity_minus_one()
  !verdict(row) && !wallet_verdict(row) && wallet_verdict(
    corpus.row_positive_anchor(),
  )
}

test the_waiting_time_exception_is_a_real_difference() {
  let row = corpus.row_same_release_w_substitution()
  eligible(row, row.params) != verdict(row)
}
