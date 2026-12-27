#!/usr/bin/env bash
# In version cho commit hiện tại, dựa trên các git tag dạng vX.Y.Z (Y, Z chạy 0-9):
#   chưa có tag -> 1.0.0, rồi 1.0.1 ... 1.0.9 -> 1.1.0 ... 1.9.9 -> 2.0.0
# Commit đã có tag (chạy lại Deploy) thì dùng lại đúng version đó.

set -euo pipefail

pattern='^v[0-9]+\.[0-9]\.[0-9]$'

latest() {
  git tag "$@" | { grep -E "$pattern" || true; } | sort -V | tail -n 1
}

current=$(latest --points-at HEAD)
if [[ -n "$current" ]]; then
  echo "${current#v}"
  exit 0
fi

last=$(latest --list)
if [[ -z "$last" ]]; then
  echo "1.0.0"
  exit 0
fi

IFS=. read -r major minor patch <<<"${last#v}"
next=$((10#$major * 100 + minor * 10 + patch + 1))
echo "$((next / 100)).$((next / 10 % 10)).$((next % 10))"
