//// The release's freshness verdict rows, run through the wallet's check.
////
//// Each row of the release records the verdict of the Lean `fresh` for one requirement, one comparison and one set of
//// inputs. The wallet's requirement is its own: no minimum count of witnesses and a window of whole minutes, with the
//// establishment comparison. A row is run through the wallet only when the Lean verdict cannot change by replacing
//// the row's requirement by the wallet's, and its recorded verdict is the expectation, never recomputed here:
////
//// - a row refused for a reason the clauses before the count and the age decide (no attestation, not minted, not the
////   checkpoint's state) is refused for the same reason whatever the requirement is;
//// - a row accepted with a requirement no weaker than the wallet's (its age window is no longer than the wallet's window
////   and its count is not below zero) is accepted by the weaker requirement.
////
//// The rows refused for too few witnesses or for age, the rows of the latest-event comparison and the rows with no
//// requirement are the library's own to judge; the wallet's tests judge age and the window through whole transactions.

use aiken/collection/list
use cardano_keri/freshness.{
  Accepted, Establishment, NoAttestation, NotCheckpointState, NotMinted, Refused,
  Requirement, Verdict,
}
use cardano_keri/freshness_vectors.{VerdictRow, data, output, policy, registry}
use sckw/attestation

/// The wallet window the rows run under: one minute, the shortest the wallet accepts.
pub const window_minutes: Int = 1

/// The rows whose recorded verdict stays the verdict under the wallet's requirement.
pub fn applies(r: VerdictRow) -> Bool {
  r.comparison == Establishment && when r.requirement is {
    Some(Requirement { max_age, .. }) ->
      max_age <= window_minutes * 60_000 && when r.expected is {
        Accepted -> True
        Refused(NoAttestation) -> True
        Refused(NotMinted) -> True
        Refused(NotCheckpointState) -> True
        _ -> False
      }
    None -> False
  }
}

/// What the wallet's check says of the row's inputs.
pub fn verdict(r: VerdictRow) -> Verdict {
  attestation.judge(
    policy,
    registry,
    window_minutes,
    r.upper,
    r.presented,
    data(r.checkpoint),
    list.map(r.held, output),
  )
}

/// A row the wallet does not run conforms vacuously; one it runs conforms when the wallet gives the recorded verdict.
pub fn conforms(r: VerdictRow) -> Bool {
  !applies(r) || verdict(r) == r.expected
}

/// How many of the rows the wallet runs.
pub fn applied(rows: List<VerdictRow>) -> Int {
  list.length(list.filter(rows, applies))
}
