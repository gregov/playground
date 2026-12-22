#!/bin/sh
# Signal Decay: does the JS port play exactly as the C? Plays the same seeded campaigns with the C rules (the files in
# playground-native/decay, driven by a copy of its test/sim.c that prints the state) and with the JS (sim.js, beside this file), and
# compares every line: the whole battle when made and after each mission, the whole campaign after each mission, drift
# and campaign end, and a summary line after every round.
#   tests/signal-decay/parity.sh [runs]    runs random-bot and runs greedy-bot campaigns (default 200 each)
#   DECAY_C=/path/to/playground-native/decay tests/signal-decay/parity.sh
set -eu
here=$(cd "$(dirname "$0")" && pwd)
native=${DECAY_C:-$here/../../../playground-native/decay}
runs=${1:-200}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# the copy of sim.c, with the dumps put in; every anchor must be found exactly once
awk '
$0 == "#include \"../decay.h\"" { print "#include \"decay.h\""; print "#include \"dump.c\""; n1++; next }
{ print }
/^ *battle_make\(&b, &c, sector\);$/ { print "dump_battle(&b);"; n2++ }
/^ *rounds\+\+;$/ { print "dump_round(&b);"; n3++ }
/^ *after_mission\(&c, &b\);$/ { print "dump_battle(&b); dump_campaign(&c);"; n4++ }
/^ *drift_cycle\(&c\);$/ { print "dump_campaign(&c);"; n5++ }
/^ *won \+= c\.won;$/ { print "dump_campaign(&c);"; n6++ }
END { if (n1 != 1 || n2 != 1 || n3 != 1 || n4 != 1 || n5 != 1 || n6 != 1) { print "parity.sh: sim.c has changed, the dumps do not fit" > "/dev/stderr"; exit 1 } }
' "$native/test/sim.c" > "$work/sim_dump.c"
cc -g -O1 -fsanitize=address,undefined -I"$native" -I"$here" "$work/sim_dump.c" "$native/rules.c" "$native/mapgen.c" \
    "$native/ship.c" "$native/save.c" -o "$work/sim"

status=0
for mode in random bot; do
    (cd "$work" && ./sim "$runs" "$mode") > "$work/c.$mode"   # the C sim writes its save beside it
    node "$here/sim.js" "$runs" "$mode" dump > "$work/js.$mode"
    missions=$(grep -c '^B ' "$work/c.$mode" || true)
    rounds=$(grep -c '^R ' "$work/c.$mode" || true)
    if cmp -s "$work/c.$mode" "$work/js.$mode"; then
        echo "$mode: identical, $runs campaigns, $((missions / 2)) missions, $rounds rounds, $(wc -l < "$work/c.$mode" | tr -d ' ') lines"
    else
        echo "$mode: DIFFERENT. First difference (< C, > JS):"
        diff "$work/c.$mode" "$work/js.$mode" | head -c 3000
        echo
        status=1
    fi
    tail -n 1 "$work/c.$mode"
done
exit $status
