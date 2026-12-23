#!/bin/sh
# usage: run-e2e.sh <screenshot dir> [code|mouse|chat|settings]
cd "$(dirname "$0")/.."; exec xvfb-run -a -s "-screen 0 1280x800x24 +extension Composite" sh -c 'openbox & xcompmgr & sleep .7; xsetroot -solid "#5b7f95" 2>/dev/null; exec timeout 100 node test/e2e.js "$@"' sh "$@"
