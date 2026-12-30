#!/bin/sh
# One suite run, with its exit code and wall time always printed.
#
# A suite killed by the command timeout (exit 124) used to read like a browser
# crash in the log, and a browser crash used to read like a pass. This prints
# the truth for every run: the exit code, the wall time, the budget, and an
# explicit KILLED line when the timeout is what ended it.
#
# usage: test/suite.sh <name> <script.mjs> [budget-seconds] [url]
name=$1
script=$2
budget=${3:-115}
url=${4:-${URL:-https://vivekpathak235.github.io/fps-shooting-game/}}
log="/tmp/suite-$name.log"
start=$(date +%s)
URL="$url" timeout "$budget" node "$script" > "$log" 2>&1
code=$?
end=$(date +%s)
wall=$((end - start))
pass=$(grep -cE '^PASS' "$log")
fail=$(grep -cE '^FAIL' "$log")
echo "SUITE $name exit=$code wall=${wall}s budget=${budget}s pass=$pass fail=$fail"
if [ "$code" -eq 124 ]; then
  echo "SUITE $name KILLED BY TIMEOUT after ${budget}s - not a pass, not a crash. Give it more time or split it."
fi
grep -E '^FAIL' "$log" | head -5
tail -2 "$log" | grep -E 'checks passed|checks' || true
