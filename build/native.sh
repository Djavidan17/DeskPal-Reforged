#!/bin/sh
# Compiles the helper programs into build/bin (needs mingw-w64; gcc for the Linux test build).
set -e; cd "$(dirname "$0")/.."; mkdir -p build/bin; X=x86_64-w64-mingw32
$X-gcc -Os -s -Wall native/hook.c -o build/bin/deskpal-hook.exe -static -luser32 -ladvapi32
$X-g++ -Os -s -Wall -municode native/watch.cpp -o build/bin/deskpal-watch.exe -static -lole32 -loleaut32 -luuid -luser32 -ladvapi32
gcc -O2 -Wall native/hook.c -o build/bin/deskpal-hook
