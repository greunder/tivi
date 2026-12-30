#!/usr/bin/env bash
# Essaie le serveur de la télé sur cet ordinateur, sans Android.
set -euo pipefail
ici="$(cd "$(dirname "$0")/.." && pwd)"; b="$(dirname "$ici")/build/serveur"; rm -rf "$b"; mkdir -p "$b"
javac -Xlint:-options -encoding UTF-8 --release 8 -d "$b" "$ici/src/io/tivi/androidtv/Serveur.java" "$ici/test/Attaques.java"
java -cp "$b" io.tivi.androidtv.Attaques
