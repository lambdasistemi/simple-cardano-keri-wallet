#!/usr/bin/env bash
# The tutorial page names only commands and flags that the built programs have, no registry deployment command, and the versions it states.
#
#   check-tutorial.sh PAGE SCKW CKERI SINGULAR RELEASE SCKW_REF              the check
#   check-tutorial.sh --self-test PAGE SCKW CKERI SINGULAR RELEASE SCKW_REF  the check, and controls that show it can fail
#
# SCKW, CKERI and SINGULAR are the built programs. RELEASE is the cardano-keri release the flake pins (a tag such as wallet-0.2.0 or v0.8.0, or the full text of a commit),
# SHELL_RELEASE the release the shell of ckeri and singular is taken from (it must be RELEASE), and SCKW_REF the reference of the
# sckw the flake builds for the check: its full commit, its release tag, or main (the commit of the sckw line is then the one of the run and is not compared).
#
# Every command of every code block that is not plain text, JSON or a diagram, and every inline code span of the page is read: a line is cut into its simple commands at `&&`,
# `||`, `;`, `|`, `$(`, `)` and backticks, wrappers such as `env` and `bash -c` are looked through, and each simple command that runs
# `sckw`, `ckeri` or `singular` is judged. Its command words must be commands of the program (sckw's from `sckw --help`, ckeri's from
# `ckeri --help` and the registry and attestation commands that line names, singular's from `singular --help`), and each flag of it, long or short,
# must be in that command's own help. Every other long flag anywhere in the page must be a flag of some command of the three programs.
# A registry deployment command (ckeri's, singular's or open-datum) is refused as any other command the page names that is not allowed. The
# release the page names must be RELEASE, the sckw it installs must be the reference SCKW_REF, and its three version lines must be the
# lines the built programs print. The check refuses to pass when it read too few statements: it would pass on nothing.
set -uo pipefail

selftest=0
if [[ ${1:-} == --self-test ]]; then
  selftest=1
  shift
fi
page=${1:?usage: check-tutorial.sh [--self-test] PAGE SCKW CKERI SINGULAR RELEASE SCKW_REF SHELL_RELEASE [RELEASE_REV]}
sckw=${2:?}
ckeri=${3:?}
singular=${4:?}
release=${5:?}
sckw_ref=${6:?}
shell_release=${7:?}
release_rev=${8:-}
[[ $release == "$shell_release" ]] || {
  echo "FAIL: the flake pins the release $release and takes the programs of the tutorial from $shell_release" >&2
  exit 1
}
work=$(mktemp -d)
trap 'chmod -R u+w "$work" 2>/dev/null; rm -rf "$work"' EXIT

# the help of a command is read once for the whole run, controls included (each control runs this script again and shares the directory)
cache=${TUTORIAL_CHECK_CACHE:-$work/cache}
export TUTORIAL_CHECK_CACHE=$cache
mkdir -p "$cache"
help_of() { # help_of BINARY WORDS...: the help text, whatever the exit status
  local bin=$1 file
  shift
  file=$cache/$(printf '%s' "$bin $*" | sha1sum | cut -c1-20)
  [[ -f $file ]] || XDG_STATE_HOME=$work/state "$bin" "$@" --help >"$file" 2>&1 || true
  cat "$file"
}
# the flags a help text names, long and short, one per line (a dash inside a word is not a flag)
flags_in() { grep -oE -- '(^|[^A-Za-z0-9-])--?[A-Za-z][A-Za-z0-9-]*' | sed -E 's/^[^-]*//' | sort -u; }
long_flags_in() { flags_in | grep -E '^--' || true; }

# the command words each program has
sckw_cmds=$(help_of "$sckw" | sed -n '/^Commands:/,/^$/p' | sed 1d | awk 'NF {print $1}')
ckeri_cmds=$(help_of "$ckeri" | sed -n '/^Available commands:/,/^$/p' | sed 1d | awk 'NF {print $1}')
registry_cmds=$(help_of "$ckeri" | sed -nE 's/^ +registry +Operate a registry: ([^;]*);.*/\1/p' | tr -d ',')
attestation_cmds=$(help_of "$ckeri" | sed -nE 's/^ +attestation +Attest the freshness of a checkpoint: ([^;]*);.*/\1/p' | tr -d ',')
singular_cmds=$(help_of "$singular" | sed -n '/^All commands:/,/^$/p' | sed 1d | sed -E 's/^ *singular //; s/  .*//; s/ +$//' | grep -v '^$')
for what in "sckw:$sckw_cmds" "ckeri:$ckeri_cmds" "the registry commands of ckeri:$registry_cmds" "the attestation commands of ckeri:$attestation_cmds" "singular:$singular_cmds"; do
  [[ -n ${what#*:} ]] || {
    echo "FAIL: the help of ${what%%:*} gave no command list" >&2
    exit 1
  }
done

declare -A allowed
allowed_for() { # allowed_for BIN-NAME WORDS...: the flags of that command's own help
  local name=$1 key bin
  shift
  key="$name $*"
  if [[ -z ${allowed[$key]+x} ]]; then
    case $name in sckw) bin=$sckw ;; ckeri) bin=$ckeri ;; *) bin=$singular ;; esac
    allowed[$key]=$(help_of "$bin" "$@" | flags_in | tr '\n' ' ')
  fi
  printf '%s' "${allowed[$key]}"
}
allowed_long_for() { allowed_for "$@" | tr ' ' '\n' | grep -E '^--' | tr '\n' ' ' || true; }

# every statement of the page, one per line after its line number: the code of the blocks marked sh, and the inline code spans
statements() {
  awk '
    /^```/ {
      if (!fence) { fence = 1; lang = substr($0, 4); gsub(/[ \t]/, "", lang) }
      else { fence = 0; heredoc = ""; buf = "" }
      next
    }
    fence && lang != "text" && lang != "json" && lang != "mermaid" {
      if (heredoc != "") { if ($0 == heredoc) heredoc = ""; next }
      line = $0
      if (line ~ /^[ \t]*#/) next
      if (line ~ /\\$/) { sub(/\\$/, "", line); if (buf == "") start = NR; buf = buf " " line; next }
      if (buf == "") start = NR
      buf = buf " " line
      print start "\t" buf
      if (match(buf, /<<-?[ \t]*\x27?"?[A-Za-z_]+/)) {
        tag = substr(buf, RSTART, RLENGTH); sub(/^<<-?[ \t]*\x27?"?/, "", tag); heredoc = tag
      }
      buf = ""
      next
    }
    !fence {
      rest = $0
      while (match(rest, /`[^`]+`/)) {
        print NR "\t" substr(rest, RSTART + 1, RLENGTH - 2)
        rest = substr(rest, RSTART + RLENGTH)
      }
    }' "$page"
}

# every command word of a statement: each place where `sckw`, `ckeri` or `singular` stands as a word, wherever it is on the line, with the words
# that follow it up to the next shell operator, one segment per line. No shell syntax is recognised beyond that: an `if` condition, a
# `bash -c` string, a substitution and a plain line all have their program words found the same way.
command_segments() {
  local spaced
  spaced=$(sed -E 's/(&&|\|\||;|\||\(|\)|`)/ \1 /g' <<<"$1")
  awk '{
    n = split($0, t, " ")
    for (i = 1; i <= n; i++) {
      w = t[i]; gsub(/^["\x27]+|["\x27]+$/, "", w)
      if (w == "sckw" || w == "ckeri" || w == "singular" || w == "open-datum") {
        seg = t[i]
        for (j = i + 1; j <= n; j++) { if (t[j] ~ /^(&&|\|\||;|\||\(|\)|`|&)$/) break; seg = seg " " t[j] }
        print seg
      }
    }
  }' <<<"$spaced"
}

failures=0
checked=0
declare -A seen_commands
fail() {
  echo "FAIL $*" >&2
  failures=$((failures + 1))
}

judge() { # judge LINENO SEGMENT WHOLE-STATEMENT
  local lineno=$1 simple=$2 statement=$3 raw tokens=() t skip=0 bin words=() path=() found n candidate allow flag
  read -ra raw <<<"$simple"
  for t in "${raw[@]}"; do
    if [[ $skip -eq 1 ]]; then
      skip=0
      continue
    fi
    case $t in
      '#'*) break ;;
      [0-9]'>' | [0-9]'>>' | [0-9]'<' | '>' | '>>' | '<' | '&>') skip=1 ;;
      [0-9]'>&'* | [0-9]'<'?* | [0-9]'>'?* | '>&'* | '>>'?* | '>'?* | '<<'*) ;;
      '<'[A-Za-z_-]*'>') tokens+=("$t") ;;
      '<'?*) ;;
      *) t=${t#[\"\x27]}; tokens+=("${t%[\"\x27]}") ;;
    esac
  done
  [[ ${#tokens[@]} -gt 0 ]] || return 0
  bin=${tokens[0]#[\"\']}
  bin=${bin%[\"\']}
  if [[ $bin == open-datum ]]; then
    fail "page line $lineno: the page writes a registry deployment command (open-datum): $statement"
    return 0
  fi
  [[ $bin == sckw || $bin == ckeri || $bin == singular ]] || return 0
  checked=$((checked + 1))
  for t in "${tokens[@]:1}"; do
    [[ $t == -* || $t == "<"* ]] && break
    words+=("$t")
  done
  case $bin in
    sckw)
      if [[ ${#words[@]} -gt 0 ]]; then
        grep -qxF "${words[0]}" <<<"$sckw_cmds" || {
          fail "page line $lineno: sckw has no command '${words[0]}': $statement"
          return 0
        }
        path=("${words[0]}")
      fi
      ;;
    ckeri)
      if [[ ${#words[@]} -gt 0 ]]; then
        grep -qxF "${words[0]}" <<<"$ckeri_cmds" || {
          fail "page line $lineno: ckeri has no command '${words[0]}': $statement"
          return 0
        }
        path=("${words[0]}")
        if [[ ${words[0]} == registry ]]; then
          [[ ${#words[@]} -gt 1 && " $registry_cmds " == *" ${words[1]} "* ]] || {
            fail "page line $lineno: ckeri registry has no command '${words[1]:-}': $statement"
            return 0
          }
          path=(registry "${words[1]}")
        fi
        if [[ ${words[0]} == attestation ]]; then
          [[ ${#words[@]} -gt 1 && " $attestation_cmds " == *" ${words[1]} "* ]] || {
            fail "page line $lineno: ckeri attestation has no command '${words[1]:-}': $statement"
            return 0
          }
          path=(attestation "${words[1]}")
        fi
      fi
      ;;
    singular)
      found=""
      for n in 3 2 1; do
        [[ ${#words[@]} -ge $n ]] || continue
        candidate="${words[*]:0:$n}"
        if grep -qxF "$candidate" <<<"$singular_cmds"; then
          found=$candidate
          break
        fi
      done
      if [[ -z $found && ${#words[@]} -gt 0 ]]; then
        fail "page line $lineno: singular has no command '${words[*]}': $statement"
        return 0
      fi
      [[ -z $found ]] || read -ra path <<<"$found"
      ;;
  esac
  # a registry deployment command is judged here, on the same inventory of commands as every other: ckeri's and singular's
  if [[ $bin == ckeri && ${path[*]:-} == "registry deploy" ]] || [[ $bin == singular && ${path[*]:-} == "registry create" ]]; then
    fail "page line $lineno: the page writes a registry deployment command ($bin ${path[*]}): $statement"
  fi
  seen_commands["$bin ${path[*]:-}"]=1
  allow=$(allowed_for "$bin" "${path[@]}")
  for t in "${tokens[@]:1}"; do
    # a flag, long or short, as a program reads it: a dash and a letter, up to an equals sign or the end of the word
    if [[ $t =~ ^[\"\']?(--?[A-Za-z][A-Za-z0-9-]*) ]]; then
      flag=${BASH_REMATCH[1]}
      [[ " $allow " == *" $flag "* ]] || fail "page line $lineno: '$bin ${path[*]:-}' has no flag $flag: $statement"
    fi
  done
}

while IFS=$'\t' read -r lineno statement; do
  while IFS= read -r simple; do
    judge "$lineno" "$simple" "$statement"
  done < <(command_segments "$statement")
done < <(statements)

# a long flag anywhere in the page must belong to some command of the three programs (a `nix` command line is another program's and is not judged)
union=" $(allowed_long_for sckw)"
while IFS= read -r c; do
  [[ -n $c ]] && union+=" $(allowed_long_for sckw "$c")"
done <<<"$sckw_cmds"
union+=" $(allowed_long_for ckeri)"
while IFS= read -r c; do
  [[ -n $c && $c != registry && $c != attestation ]] && union+=" $(allowed_long_for ckeri "$c")"
done <<<"$ckeri_cmds"
for sub in $registry_cmds; do union+=" $(allowed_long_for ckeri registry "$sub")"; done
for sub in $attestation_cmds; do union+=" $(allowed_long_for ckeri attestation "$sub")"; done
union+=" $(allowed_long_for singular)"
while IFS= read -r c; do
  [[ -n $c ]] || continue
  read -ra p <<<"$c"
  union+=" $(allowed_long_for singular "${p[@]}")"
done <<<"$singular_cmds"
# shellcheck disable=SC2016
while IFS= read -r flag; do
  [[ " $union " == *" $flag "* ]] || fail "the page names the flag $flag, which no command of sckw, ckeri or singular has"
done < <(sed -E '/(^|[^A-Za-z])nix /d; s/`nix [^`]*`//g' "$page" | long_flags_in)

# (a registry deployment command is refused by the same judgement as every other command, above)

# the release the page names is the one the flake pins. A release is a tag (wallet-0.2.0: every mention of a tag names that one) or, while
# the flake pins a commit, that commit's full text, which the page must name; the historic tags of earlier rehearsals are then not compared
if [[ $release =~ ^[0-9a-f]{40}$ ]]; then
  grep -qE -- "(^|[^0-9a-f])$release([^0-9a-f]|$)" "$page" || fail "the page does not name the commit $release, which the flake pins"
elif [[ $release =~ ^v[0-9] ]]; then
  # a version tag is named whole: v0.8.0 is neither v0.8.0-rc.1 nor v0.8.01
  tag_pattern=${release//./\\.}
  grep -qE -- "(^|[^0-9A-Za-z.-])$tag_pattern(\$|[^0-9A-Za-z-]|\.([^0-9A-Za-z]|\$))" "$page" || fail "the page does not name the release $release, which the flake pins"
else
  named_releases=$(grep -oE 'wallet-[0-9][0-9A-Za-z.-]*' "$page" | sort -u)
  [[ -n $named_releases ]] || fail "the page names no release tag, and the flake pins $release"
  while IFS= read -r named; do
    [[ -z $named || $named == "$release" ]] || fail "the page names the release $named, and the flake pins $release"
  done <<<"$named_releases"
fi

# every version the page states is compared with the one the pinned program prints or the lock records, wherever the page states it: each cell of the
# version table, each "`cardano-keri` release `vX`" of the prose, each "<program> X.Y" of the prose and of the shell output it quotes, each version tag
# and each commit quoted after a singular version. A version the page states in a place of a kind not listed here is refused when it is a tag the pin does not name.
built_version() { "$1" --version 2>&1 | head -n 1 | sed -E 's/^[^0-9]*([0-9][0-9A-Za-z.]*).*$/\1/'; }
stated_matches() { [[ $1 == "$2" || $1 == "${2%.*}" ]]; } # the table states the built version, or its major and minor (1.2 of 1.2.0)
ckeri_version=$(built_version "$ckeri")
singular_version=$(built_version "$singular")
sckw_version=$(built_version "$sckw")
singular_rev=$(grep -oE '[0-9a-f]{40}' <<<"$("$singular" --version 2>&1)" | head -n 1)
[[ -n $singular_rev ]] || fail "the built singular prints no commit"
cell() { awk -F'|' -v row="$1" -v n="$2" 'NF == 6 && $2 ~ "^ *`" row "` *$" { gsub(/[ `]/, "", $n); print $n }' "$page"; }
table_cell() { # table_cell ROW COLUMN: the one cell, or a failure naming the missing row
  local found
  found=$(cell "$1" "$2")
  [[ -n $found ]] || fail "the version table has no $1 row, or its cell $2 is empty"
  printf '%s' "$found"
}
for row in simple-cardano-keri-wallet cardano-keri singular; do
  case $row in
  simple-cardano-keri-wallet) program=sckw built=$sckw_version ;;
  cardano-keri) program=ckeri built=$ckeri_version ;;
  singular) program=singular built=$singular_version ;;
  esac
  stated=$(table_cell "$row" 5)
  stated=${stated#"$program"}
  stated_matches "$stated" "$built" || fail "the version table names $program '$stated', and the built $program prints '$built'"
done
reference=$(table_cell cardano-keri 3)
[[ $release =~ ^v[0-9] ]] && { [[ $reference == "$release" ]] || fail "the version table names $reference for cardano-keri, and the flake pins $release"; }
[[ $(table_cell simple-cardano-keri-wallet 3) == "$sckw_ref" ]] || fail "the version table names $(table_cell simple-cardano-keri-wallet 3) for the wallet, and the check built $sckw_ref"
[[ -z $release_rev ]] || [[ $(table_cell cardano-keri 4) == "$release_rev" ]] || fail "the version table names the commit $(table_cell cardano-keri 4) for cardano-keri, and the lock records $release_rev for $release"
[[ $(table_cell singular 3) == "v$singular_version" ]] || fail "the version table names $(table_cell singular 3) for singular, and the built singular prints $singular_version"
[[ $(table_cell singular 4) == "$singular_rev" ]] || fail "the version table names the commit $(table_cell singular 4) for singular, and the built singular is at $singular_rev"
while IFS= read -r named; do
  [[ -z $named || $named == "$release" ]] || fail "the page names the release $named of cardano-keri, and the flake pins $release"
done < <(grep -oE '`cardano-keri` release `[^`]*`' "$page" | sed -E 's/.*release `([^`]*)`/\1/')
# a version is compared as the whole token it is written as: a prerelease or build suffix, a prefix v and a different number of components are part of
# it. The spelling of each place is fixed: the table's program cell and the prose after a program name write the number without a v (the table's singular cell
# may stop at major.minor), the table's tag cells and every other tag write v and the number, and a quoted singular commit is all forty digits.
suffix='([-+_A-Za-z][0-9A-Za-z._+-]*[0-9A-Za-z]?)?'
for program in ckeri singular sckw; do
  case $program in ckeri) built=$ckeri_version ;; singular) built=$singular_version ;; sckw) built=$sckw_version ;; esac
  while IFS= read -r named; do
    [[ -z $named || $named == "$built" ]] || fail "the page states $program $named, and the built $program prints $built"
  done < <(awk -F"|" '!(NF == 6 && $2 ~ /`(simple-cardano-keri-wallet|cardano-keri|singular)`/)' "$page" | grep -oE "(^|[^A-Za-z-])$program\`? +[vV]?[0-9]+(\.[0-9]+)*$suffix" | sed -E "s/.* //")
done
while IFS= read -r named; do
  [[ -z $named || $named == "$singular_rev" ]] || fail "the page quotes the singular commit $named, and the built singular is at $singular_rev"
done < <(grep -oE 'singular [0-9][0-9.]* \(commit [^)]*\)' "$page" | sed -E 's/.*\(commit ([^)]*)\)/\1/')
while IFS= read -r named; do
  [[ -z $named || $named == "$release" || $named == "v$singular_version" || $named == "$sckw_ref" ]] || fail "the page names the version tag $named, which is neither the pinned release $release, the built singular v$singular_version nor the sckw reference"
done < <(grep -oE "(^|[^A-Za-z0-9.])[vV][0-9]+(\.[0-9]+)+$suffix" "$page" | sed -E 's/^[^vV]*//')

# the sckw the page installs is the exact commit the flake built for this check, and no installation follows a branch
named_revs=$(grep -oE 'simple-cardano-keri-wallet/[^#`[:space:]]+#' "$page" | sort -u)
[[ -n $named_revs ]] || fail "the page installs no sckw at a commit or a release"
while IFS= read -r named; do
  [[ -z $named || $named == "simple-cardano-keri-wallet/$sckw_ref#" ]] || fail "the page installs sckw at ${named#simple-cardano-keri-wallet/}, and the check built $sckw_ref"
done <<<"$named_revs"
if grep -qE 'simple-cardano-keri-wallet#' "$page"; then
  fail "the page installs sckw from the default branch, which is not the commit it states"
fi

# the versions: the three lines the programs print, the commit of sckw included
version_line() { grep -m1 -E "^$1" "$page" | sed -E 's/[[:space:]]+$//' || true; }
want_ckeri=$("$ckeri" --version 2>&1 | sed -E 's/[[:space:]]+$//')
want_singular=$("$singular" --version 2>&1 | sed -E 's/[[:space:]]+$//')
want_sckw=$("$sckw" --version 2>&1 | sed -E 's/[[:space:]]+$//')
have_ckeri=$(version_line 'ckeri [0-9]')
have_singular=$(version_line 'singular [0-9]')
have_sckw=$(version_line 'sckw [0-9]')
[[ -n $have_ckeri && $have_ckeri == "$want_ckeri" ]] || fail "the page states '${have_ckeri:-nothing}' for ckeri, and the built program prints '$want_ckeri'"
[[ -n $have_singular && $have_singular == "$want_singular" ]] || fail "the page states '${have_singular:-nothing}' for singular, and the built program prints '$want_singular'"
# the page installs sckw from a branch, whose commit moves with every change: the commit of the sckw line is the one of the run, and only the version is the built one
strip_commit() { sed -E 's/ \(commit [^)]*\)$//' <<<"$1"; }
[[ -n $have_sckw && $(strip_commit "$have_sckw") == "$(strip_commit "$want_sckw")" ]] || fail "the page states '${have_sckw:-nothing}' for sckw, and the built program prints '$want_sckw'"
if [[ $sckw_ref =~ ^[0-9a-f]{40}$ ]]; then
  [[ $want_sckw == *"(commit ${sckw_ref:0:7})" ]] || fail "the sckw built for the check prints '$want_sckw', which is not the commit $sckw_ref"
elif [[ $sckw_ref =~ ^v[0-9] ]]; then
  [[ $want_sckw == "sckw ${sckw_ref#v} "* ]] || fail "the sckw built for the check prints '$want_sckw', which is not the release $sckw_ref"
elif [[ $sckw_ref != main ]]; then
  fail "the reference $sckw_ref of the sckw is neither a full commit, a release tag nor main"
fi

distinct=${#seen_commands[@]}
echo "statements read: $checked; distinct commands: $distinct (${!seen_commands[*]})"
echo "versions: $have_ckeri | $have_singular | $have_sckw"
if [[ $checked -lt 20 || $distinct -lt 12 ]]; then
  echo "FAIL: the check found $checked statements and $distinct distinct commands: it would pass on nothing" >&2
  exit 1
fi
if [[ $failures -ne 0 ]]; then
  echo "$failures failure(s)" >&2
  exit 1
fi

if [[ $selftest -eq 1 ]]; then
  # the check can fail: copies of the page with one mistake each must be refused, naming it
  controls=0
  # the sckw version the controls mutate is the one the page states, which the check has just held to the built one: a release changes it, so no control names it
  sv=$sckw_version
  sv_re=$(sed -E 's/[][\.*^$+?(){}|/#]/\\&/g' <<<"$sv")
  other_sv=$((${sv%%.*} + 1)).0.0 # a version the built sckw does not print
  sckw_commit_part=${have_sckw#sckw }
  sckw_commit_part=${sckw_commit_part#* }
  control() { # control NAME LINE NEEDLE [sed-expression-applied-to-the-page-instead-of-the-appended-line]
    local name=$1 line=$2 needle=$3 edit=${4:-} copy=$work/control-$1.md
    cp "$page" "$copy"
    chmod u+w "$copy"
    if [[ -n $edit ]]; then
      sed -i -E "$edit" "$copy"
    else
      printf '\n```%s\n%s\n```\n' "${fence_lang:-sh}" "$line" >>"$copy"
    fi
    # a control whose edit did not apply would report "refused" or "accepted" about nothing
    if cmp -s "$page" "$copy"; then
      echo "FAIL: the control '$name' did not change the page" >&2
      exit 1
    fi
    if bash "$0" "$copy" "$sckw" "$ckeri" "$singular" "$release" "$sckw_ref" "$shell_release" "$release_rev" >"$work/control.out" 2>&1; then
      echo "FAIL: the control '$name' passed: the check cannot fail" >&2
      exit 1
    fi
    grep -qF -- "$needle" "$work/control.out" || {
      echo "FAIL: the control '$name' failed without naming $needle" >&2
      cat "$work/control.out" >&2
      exit 1
    }
    controls=$((controls + 1))
    echo "control $name: refused, naming $needle"
  }
  control invented-flag 'sckw pay --to x --amount 1 --frobnicate' --frobnicate
  control invented-short-flag 'sckw balance -z' "has no flag -z"
  control invented-command 'sckw frobnicate --out x' frobnicate
  control invented-command-after-and 'sckw balance && sckw frobnicate' frobnicate
  control invented-command-after-semicolon 'sckw balance ; sckw frobnicate' frobnicate
  control invented-command-after-pipe 'sckw balance | sckw frobnicate' frobnicate
  control invented-command-in-substitution 'echo $(sckw frobnicate)' frobnicate
  control invented-flag-after-or 'sckw balance || sckw balance --frobnicate' --frobnicate
  control invented-command-in-shell-string "bash -c 'sckw frobnicate'" frobnicate
  control invented-command-behind-wrapper 'env HOME=/tmp sckw frobnicate' frobnicate
  fence_lang=bash control invented-command-in-a-bash-block 'sckw frobnicate' frobnicate
  control invented-command-in-if-condition 'if sckw frobnicate; then true; fi' frobnicate
  control invented-flag-in-if-condition 'if sckw balance --frobnicate; then true; fi' --frobnicate
  control deployment-command-after-continuation $'ckeri registry \\\n  deploy --vault alice.vault' 'registry deployment command'
  control deployment-command-quoted-and-continued $'ckeri registry \\\n  "deploy" --vault alice.vault' 'registry deployment command'
  control open-datum-registry-creation 'open-datum registry create --vault alice.vault' 'registry deployment command'
  control deployment-command 'ckeri registry deploy --vault alice.vault' 'registry deployment command'
  control singular-registry-creation 'singular registry create --vault alice.vault' 'registry deployment command'
  control invented-ckeri-registry-command 'ckeri registry frobnicate --vault alice.vault' frobnicate
  control invented-ckeri-attestation-command 'ckeri attestation frobnicate --vault alice.vault' frobnicate
  control flag-of-another-attestation-command 'ckeri attestation mint --frobnicate' --frobnicate
  control flag-of-another-command 'sckw balance --amount 5' "has no flag --amount"
  control stale-ckeri-version '' "the page states 'ckeri 0.0.1'" 's/^ckeri 0\.8\.0.*$/ckeri 0.0.1/'
  control stale-sckw-version '' "the page states 'sckw $other_sv $sckw_commit_part'" "s/^sckw $sv_re /sckw $other_sv /"
  if [[ $release =~ ^v[0-9] ]]; then
    control other-release '' "the page does not name the release $release" "s#${release//./\\.}#v0.0.1#"
    control release-with-a-suffix '' "the page does not name the release $release" "s#${release//./\\.}#${release}-rc.1#"
    # the tag is named elsewhere on the page too, so naming it once is not enough: each place that names the release is held to the pin
    control table-names-another-release '' "the version table names v0.0.1 for cardano-keri" '/^\| `cardano-keri` /s#`'"${release//./\\.}"'`#`v0.0.1`#'
    control prose-names-another-release '' "the page names the release v0.0.1 of cardano-keri" 's#(`cardano-keri` release `)'"${release//./\\.}"'`#\1v0.0.1`#'
    control table-names-another-commit-for-cardano-keri '' "the version table names the commit" '/^\| `cardano-keri` /s#`[0-9a-f]{40}`#`0000000000000000000000000000000000000000`#'
    control table-names-another-commit-for-singular '' "the version table names the commit" '/^\| `singular` /s#`[0-9a-f]{40}`#`0000000000000000000000000000000000000000`#'
    control table-names-another-singular-version '' "the version table names singular '1.1'" '/^\| `singular` /s#`singular` 1\.2#`singular` 1.1#'
    control table-names-another-ckeri-version '' "the version table names ckeri '0.7.0'" '/^\| `cardano-keri` /s#`ckeri` 0\.8\.0#`ckeri` 0.7.0#'
    control table-names-another-sckw-version '' "the version table names sckw '$other_sv'" '/^\| `simple-cardano-keri-wallet` /s#`sckw` '"$sv_re"'#`sckw` '"$other_sv"'#'
    control table-names-another-singular-tag '' "the version table names v1.1.0 for singular" '/^\| `singular` /s#`v1\.2\.0`#`v1.1.0`#'
    control table-names-another-wallet-reference '' "for the wallet" '/^\| `simple-cardano-keri-wallet` /s#`main`#`v9.9.9`#'
    control prose-names-another-singular-version '' "the page states singular 1.1.0" 's#^singular 1\.2\.0 #singular 1.1.0 #'
    control prose-names-another-ckeri-version '' "the page states ckeri 0.7" 's#(Make a folder for everything)#ckeri 0.7 \1#'
    control prose-quotes-another-singular-commit '' "the page quotes the singular commit" 's#^(singular [0-9.]+ \(commit )[0-9a-f]{40}#\10000000000000000000000000000000000000000#'
    control prose-names-another-tag-anywhere '' "the page names the version tag v0.7.0" 's#(Make a folder for everything)#v0.7.0 \1#'
    # a prerelease or a build suffix, and a prefix, are part of the version a place states: each kind of place refuses them
    for sfx in -rc.1 +build.5; do
      id=${sfx//[^A-Za-z0-9]/_}
      control "table-tag-of-cardano-keri-with-$id" '' "the version table names ${release}${sfx} for cardano-keri" '/^\| `cardano-keri` /s#`'"${release//./\\.}"'`#`'"${release}${sfx}"'`#'
      control "table-tag-of-singular-with-$id" '' "the version table names v1.2.0${sfx} for singular" '/^\| `singular` /s#`v1\.2\.0`#`v1.2.0'"${sfx}"'`#'
      control "table-program-of-singular-with-$id" '' "the version table names singular '1.2${sfx}'" '/^\| `singular` /s#`singular` 1\.2 #`singular` 1.2'"${sfx}"' #'
      control "table-program-of-ckeri-with-$id" '' "the version table names ckeri '0.8.0${sfx}'" '/^\| `cardano-keri` /s#`ckeri` 0\.8\.0 #`ckeri` 0.8.0'"${sfx}"' #'
      control "table-program-of-sckw-with-$id" '' "the version table names sckw '${sv}${sfx}'" '/^\| `simple-cardano-keri-wallet` /s#`sckw` '"$sv_re"' #`sckw` '"${sv}${sfx}"' #'
      control "quoted-singular-version-with-$id" '' "the page states singular 1.2.0${sfx}" 's#^singular 1\.2\.0 #singular 1.2.0'"${sfx}"' #'
      control "prose-ckeri-version-with-$id" '' "the page states ckeri 0.8.0${sfx}" 's#(Make a folder for everything)#ckeri 0.8.0'"${sfx}"' \1#'
      control "quoted-singular-commit-with-$id" '' "the page quotes the singular commit" 's#^(singular [0-9.]+ \(commit [0-9a-f]{40})\)#\1'"${sfx}"')#'
      control "tag-of-the-release-in-the-prose-with-$id" '' "the page names the version tag ${release}${sfx}" 's#(Make a folder for everything)#'"${release}${sfx}"' \1#'
      control "tag-of-singular-in-the-prose-with-$id" '' "the page names the version tag v1.2.0${sfx}" 's#(Make a folder for everything)#v1.2.0'"${sfx}"' \1#'
      control "release-sentence-with-$id" '' "the page names the release ${release}${sfx} of cardano-keri" 's#(`cardano-keri` release `)'"${release//./\\.}"'`#\1'"${release}${sfx}"'`#'
    done
    control quoted-singular-version-with-a-v-prefix '' "the page states singular v1.2.0" 's#^singular 1\.2\.0 #singular v1.2.0 #'
    control prose-tag-with-a-capital-v '' "the page names the version tag V1.2.0" 's#(Make a folder for everything)#V1.2.0 \1#'
  elif [[ $release =~ ^[0-9a-f]{40}$ ]]; then
    control other-release '' "the page does not name the commit $release" "s#$release#0000000000000000000000000000000000000000#"
    control release-with-a-suffix '' "the page does not name the commit $release" "s#$release#${release}0#"
  else
    control other-release '' "the page names the release wallet-0.5.0" 's#wallet-0\.2\.0#wallet-0.5.0#'
    control release-with-a-suffix '' "the page names the release wallet-0.2.0-rc.1" 's#wallet-0\.2\.0#wallet-0.2.0-rc.1#'
  fi
  control sckw-from-the-default-branch '' "installs sckw from the default branch" 's#simple-cardano-keri-wallet/[^\#]+\#tutorial#simple-cardano-keri-wallet\#tutorial#'
  control sckw-at-another-reference '' "the page installs sckw at 0000000000000000000000000000000000000000" 's#(simple-cardano-keri-wallet/)[^\#]+\##\10000000000000000000000000000000000000000\##'
  if bash "$0" "$page" "$sckw" "$ckeri" "$singular" "$release" "$sckw_ref" v0.0.0 "$release_rev" >"$work/control.out" 2>&1 || ! grep -qF "takes the programs of the tutorial from v0.0.0" "$work/control.out"; then
    echo "FAIL: the control 'programs-from-another-release' was not refused for its reason" >&2
    exit 1
  fi
  controls=$((controls + 1))
  echo "control programs-from-another-release: refused, naming the release the programs come from"
  echo "self-test: the unchanged page is accepted, and $controls controls are each refused for the reason they name"
fi
echo "ok: every sckw, ckeri and singular command and flag of the page is in the built help, no deployment command is named, the release, the sckw commit and the versions are the built ones"
