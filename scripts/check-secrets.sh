#!/usr/bin/env bash
# check-secrets.sh — PROVIDED for Lab 12. Run it inside your project.
# Is any value from your local .env files in this repository: staged, or in any
# commit of any branch? Looks for the value itself and for its base64 form.
# It prints names and commits, never a value.
# Exit code: 0 clean, 1 something found, 2 nothing to check.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
found=0
checked=0

# 1. No .env file may ever have been committed (.env.example holds no secret).
files=$(git log --all -m --name-only --format= -- ':(glob)**/.env' ':(glob)**/.env.*' \
  | sort -u | grep -v '\.env\.example$' || true)
if [ -n "$files" ]; then
  echo "FOUND  committed at some point: $files"
  found=1
fi

# 2. No value from those files may be in a commit, or staged for the next one.
for f in .env .env.*; do
  if [ ! -f "$f" ] || [ "$f" = .env.example ]; then continue; fi
  while IFS='=' read -r key value || [ -n "$key" ]; do
    case $key in ''|\#*) continue ;; esac
    if [ -z "$value" ]; then continue; fi
    checked=$((checked + 1))
    for form in "$value" "$(printf %s "$value" | base64 | tr -d '\n')"; do
      commits=$(git log --all -m --format='%h' -S"$form" | sort -u | tr '\n' ' ')
      if [ -n "$commits" ]; then
        echo "FOUND  $key from $f is in commit(s): $commits"
        found=1
      fi
      if git grep --cached -qF -e "$form"; then
        echo "FOUND  $key from $f is in a tracked or staged file"
        found=1
      fi
    done
  done < "$f"
done

if [ "$checked" = 0 ]; then echo "no .env values here to look for"; exit 2; fi
if [ "$found" = 0 ]; then
  echo "clean: $checked value(s) checked against $(git rev-list --all --count) commits"
fi
exit "$found"
