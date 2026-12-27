#!/bin/bash
# Builds main.m together with the fake iOS:  apt install clang gobjc libgnustep-base-dev
cd "$(dirname "$0")/.."
INC=$(dirname "$(dirname "$(find /usr/lib/gcc -name objc.h | head -1)")")
CF="-fobjc-runtime=gcc -DHOST_TEST -I$INC $(gnustep-config --objc-flags | sed 's/-MMD -MP//;s/-Wall//') -w"
clang $CF -c main.m -o /tmp/h1.o && clang $CF -c test/fake_ios.m -o /tmp/h2.o && gcc /tmp/h1.o /tmp/h2.o -o "${1:-/tmp/host}" $(gnustep-config --base-libs)
