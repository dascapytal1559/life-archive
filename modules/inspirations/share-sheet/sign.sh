#!/bin/sh
# Builds and signs the Inspire shortcut: Inspire.shortcut, installable on the iPhone (and the Mac).
# Takes the address of the archive's capture route (README.md). The signing mode "anyone" lets a phone that has never seen this Mac install it.
set -e
command -v shortcuts >/dev/null || { echo "Only macOS can sign a shortcut (its shortcuts command): run this on a Mac." >&2; exit 1; }
cd "$(dirname "$0")"
python3 -I build-shortcut.py "$@"
shortcuts sign --mode anyone --input Inspire.unsigned.shortcut --output Inspire.shortcut
ls -l Inspire.shortcut
