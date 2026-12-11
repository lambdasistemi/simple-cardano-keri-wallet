#!/usr/bin/env bash
# The tutorial page names only commands and flags that the built programs have, and no registry deployment command.
#
#   check-tutorial.sh PAGE SCKW CKERI SINGULAR              the check
#   check-tutorial.sh --self-test PAGE SCKW CKERI SINGULAR  the check, and controls that show it can fail
#
# Every `sckw ...`, `ckeri ...` and `singular ...` statement of the page is read (the lines of the fenced blocks marked `sh`, continuation
# lines joined and the bodies of here-documents left out, and the inline code spans). Its command words must be commands of the program
# (sckw's from `sckw --help`, ckeri's from `ckeri --help` and the registry commands that line names, singular's from `singular --help`),
# and each --flag of the statement must be in that command's own help. Every other --flag anywhere in the page must be a flag of some
# command of the three programs. A registry deployment command (ckeri's or singular's) is refused wherever the page writes it, in a
# statement or in prose. The three version lines of the page must be the lines the built programs print. The check refuses to pass when
# it read too few statements: it would pass on nothing.
set -uo pipefail

selftest=0
if [[ ${1:-} == --self-test ]]; then
  selftest=1
  shift
fi
page=${1:?usage: check-tutorial.sh [--self-test] PAGE SCKW CKERI SINGULAR}
sckw=${2:?}
ckeri=${3:?}
singular=${4:?}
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
flags_in() { grep -oE -- '--[a-z][a-z0-9-]*' | sort -u; }

# the command words each program has
sckw_cmds=$(help_of "$sckw" | sed -n '/^Commands:/,/^$/p' | sed 1d | awk 'NF {print $1}')
ckeri_cmds=$(help_of "$ckeri" | sed -n '/^Available commands:/,/^$/p' | sed 1d | awk 'NF {print $1}')
registry_cmds=$(help_of "$ckeri" | sed -nE 's/^ +registry +Operate a registry: ([^;]*);.*/\1/p' | tr -d ',')
singular_cmds=$(help_of "$singular" | sed -n '/^All commands:/,/^$/p' | sed 1d | sed -E 's/^ *singular //; s/  .*//; s/ +$//' | grep -v '^$')
for what in "sckw:$sckw_cmds" "ckeri:$ckeri_cmds" "the registry commands of ckeri:$registry_cmds" "singular:$singular_cmds"; do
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

# every statement of the page, one per line after its line number: the code of the blocks marked sh, and the inline code spans
statements() {
  awk '
    /^```/ {
      if (!fence) { fence = 1; lang = substr($0, 4); gsub(/[ \t]/, "", lang) }
      else { fence = 0; heredoc = ""; buf = "" }
      next
    }
    fence && lang == "sh" {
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

failures=0
checked=0
declare -A seen_commands
fail() {
  echo "FAIL $*" >&2
  failures=$((failures + 1))
}

while IFS=$'\t' read -r lineno statement; do
  read -ra raw <<<"$statement"
  tokens=()
  skip=0
  for t in "${raw[@]}"; do
    if [[ $skip -eq 1 ]]; then
      skip=0
      continue
    fi
    case $t in
      '|' | '||' | '&&' | ';' | '#'*) break ;;
      [0-9]'>' | [0-9]'>>' | [0-9]'<' | '>' | '>>' | '<' | '&>') skip=1 ;;
      [0-9]'>&'* | [0-9]'<'?* | [0-9]'>'?* | '>&'* | '>>'?* | '>'?* | '<<'*) ;;
      '<'[A-Za-z_-]*'>') tokens+=("$t") ;;
      '<'?*) ;;
      *) tokens+=("$t") ;;
    esac
  done
  [[ ${#tokens[@]} -gt 0 ]] || continue
  bin=${tokens[0]}
  [[ $bin == sckw || $bin == ckeri || $bin == singular ]] || continue
  checked=$((checked + 1))
  words=()
  for t in "${tokens[@]:1}"; do
    [[ $t == -* || $t == "<"* ]] && break
    words+=("$t")
  done
  path=()
  case $bin in
    sckw)
      if [[ ${#words[@]} -gt 0 ]]; then
        grep -qxF "${words[0]}" <<<"$sckw_cmds" || {
          fail "page line $lineno: sckw has no command '${words[0]}': $statement"
          continue
        }
        path=("${words[0]}")
      fi
      ;;
    ckeri)
      if [[ ${#words[@]} -gt 0 ]]; then
        grep -qxF "${words[0]}" <<<"$ckeri_cmds" || {
          fail "page line $lineno: ckeri has no command '${words[0]}': $statement"
          continue
        }
        path=("${words[0]}")
        if [[ ${words[0]} == registry ]]; then
          [[ ${#words[@]} -gt 1 && " $registry_cmds " == *" ${words[1]} "* ]] || {
            fail "page line $lineno: ckeri registry has no command '${words[1]:-}': $statement"
            continue
          }
          path=(registry "${words[1]}")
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
        continue
      fi
      [[ -z $found ]] || read -ra path <<<"$found"
      ;;
  esac
  seen_commands["$bin ${path[*]:-}"]=1
  allow=$(allowed_for "$bin" "${path[@]}")
  for t in "${tokens[@]:1}"; do
    if [[ $t =~ ^\"?(--[a-z][a-z0-9-]*) ]]; then
      flag=${BASH_REMATCH[1]}
      [[ " $allow " == *" $flag "* ]] || fail "page line $lineno: '$bin ${path[*]:-}' has no flag $flag: $statement"
    fi
  done
done < <(statements)

# a flag anywhere in the page must belong to some command of the three programs (a `nix` command line is another program's and is not judged)
union=" $(allowed_for sckw)"
while IFS= read -r c; do
  [[ -n $c ]] && union+=" $(allowed_for sckw "$c")"
done <<<"$sckw_cmds"
union+=" $(allowed_for ckeri)"
while IFS= read -r c; do
  [[ -n $c && $c != registry ]] && union+=" $(allowed_for ckeri "$c")"
done <<<"$ckeri_cmds"
for sub in $registry_cmds; do union+=" $(allowed_for ckeri registry "$sub")"; done
union+=" $(allowed_for singular)"
while IFS= read -r c; do
  [[ -n $c ]] || continue
  read -ra p <<<"$c"
  union+=" $(allowed_for singular "${p[@]}")"
done <<<"$singular_cmds"
# shellcheck disable=SC2016
while IFS= read -r flag; do
  [[ " $union " == *" $flag "* ]] || fail "the page names the flag $flag, which no command of sckw, ckeri or singular has"
done < <(sed -E '/(^|[^A-Za-z])nix /d; s/`nix [^`]*`//g' "$page" | flags_in)

# no registry deployment command: ckeri's `registry deploy`, singular's `registry create`, and open-datum, wherever the page writes them
deployments=0
while IFS= read -r hit; do
  fail "the page writes a registry deployment command: $hit"
  deployments=$((deployments + 1))
done < <(grep -n -i -E 'registry[ `]+(deploy|create)|open-datum' "$page")

# the versions: the three lines the programs print
version_line() { grep -m1 -E "^$1" "$page" | sed -E 's/[[:space:]]+$//'; }
want_ckeri=$("$ckeri" --version 2>&1 | sed -E 's/[[:space:]]+$//')
want_singular=$("$singular" --version 2>&1 | sed -E 's/[[:space:]]+$//')
want_sckw=$("$sckw" --version 2>&1 | sed -E 's/[[:space:]]+$//')
have_ckeri=$(version_line 'ckeri [0-9]')
have_singular=$(version_line 'singular [0-9]')
have_sckw=$(version_line 'sckw [0-9]')
[[ -n $have_ckeri && $have_ckeri == "$want_ckeri" ]] || fail "the page states '${have_ckeri:-nothing}' for ckeri, and the built program prints '$want_ckeri'"
[[ -n $have_singular && $have_singular == "$want_singular" ]] || fail "the page states '${have_singular:-nothing}' for singular, and the built program prints '$want_singular'"
# sckw is built from the commit under test; the page names the commit its run was made with, so the number and the form of the line are compared
shape() { sed -E 's/\(commit [0-9a-f]{7,40}(-dirty)?\)/(commit COMMIT)/' <<<"$1"; }
[[ -n $have_sckw && $(shape "$have_sckw") == "$(shape "$want_sckw")" && $have_sckw == *"(commit "* ]] ||
  fail "the page states '${have_sckw:-nothing}' for sckw, and the built program prints a line shaped '$(shape "$want_sckw")'"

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
  # the check can fail: a copy of the page with one invented flag, one invented command, a deployment command, and the other mistakes
  # it names must each be refused, naming it
  controls=0
  control() { # control NAME LINE NEEDLE [sed-expression-applied-to-the-page-instead-of-the-appended-line]
    local name=$1 line=$2 needle=$3 edit=${4:-} copy=$work/control-$1.md
    cp "$page" "$copy"
    chmod u+w "$copy"
    if [[ -n $edit ]]; then
      sed -i -E "$edit" "$copy"
    else
      printf '\n```sh\n%s\n```\n' "$line" >>"$copy"
    fi
    # a control whose edit did not apply would report "refused" or "accepted" about nothing
    if cmp -s "$page" "$copy"; then
      echo "FAIL: the control '$name' did not change the page" >&2
      exit 1
    fi
    if bash "$0" "$copy" "$sckw" "$ckeri" "$singular" >"$work/control.out" 2>&1; then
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
  control invented-command 'sckw frobnicate --out x' frobnicate
  control deployment-command 'ckeri registry deploy --vault alice.vault' 'registry deployment command'
  control singular-registry-creation 'singular registry create --vault alice.vault' 'registry deployment command'
  control invented-ckeri-registry-command 'ckeri registry frobnicate --vault alice.vault' frobnicate
  control flag-of-another-command 'sckw balance --amount 5' "has no flag --amount"
  control stale-ckeri-version '' "the page states 'ckeri 0.0.1'" 's/^ckeri 0\.6\.0.*$/ckeri 0.0.1/'
  # the controls above each refuse for the one reason they name; the page itself, unchanged, is accepted (it is what ran above)
  echo "self-test: the unchanged page is accepted, and $controls controls are each refused for the reason they name"
fi
echo "ok: every sckw, ckeri and singular command and flag of the page is in the built help, no deployment command is named, the versions are the built ones"
