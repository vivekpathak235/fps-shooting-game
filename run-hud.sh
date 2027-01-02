#!/bin/bash
cd /workspace/fps/dist || exit 1
python3 -m http.server 8099 --bind 127.0.0.1 >/tmp/http.log 2>&1 &
SRV=$!
sleep 1
cd /workspace/fps || exit 1
node test/hud-overlap.mjs
RC=$?
kill $SRV 2>/dev/null; wait $SRV 2>/dev/null
exit $RC
