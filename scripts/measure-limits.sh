#!/usr/bin/env bash
# What limits Fieldkit today (DNK-117), measured on its image:
#
#   scripts/measure-limits.sh <image> [output file, default limits.json]
#
# The image size; the time from `docker run` to the server answering /ready, with the generated
# forms of scripts/measure-limits.mjs; its memory at rest and the most it used while taking
# submissions as fast as 16 callers send them; and, per form size, the time to read it and submit
# it (measure-limits.mjs). The per-address submission limit is raised for the measure only. Needs
# Docker, Node 22, curl, jq and bc. Nothing here fails on a figure: it measures.
set -euo pipefail

image="${1:?usage: scripts/measure-limits.sh <image> [output file]}"
out="${2:-limits.json}"
root="$(cd "$(dirname "$0")/.." && pwd)"
forms="$(mktemp -d)"
name="fieldkit-limits-$$"
cleanup() {
  docker rm -f "$name" >/dev/null 2>&1 || true
  rm -rf "$forms"
}
trap cleanup EXIT

mib() {
  docker stats --no-stream --format '{{.MemUsage}}' "$name" \
    | awk '{ v = $1; n = v + 0; u = v; sub(/^[0-9.]+/, "", u);
             if (u == "KiB" || u == "kB") n /= 1024; else if (u == "GiB" || u == "GB") n *= 1024;
             else if (u == "B") n /= 1048576; printf "%.1f\n", n }'
}

settings=$(node "$root/scripts/measure-limits.mjs" forms "$forms")
chmod -R a+rX "$forms"
started=$(date +%s.%N)
docker run -d --name "$name" -p 127.0.0.1:8079:8070 -v "$forms:/forms:ro" \
  -e FIELDKIT_FORMS="$settings" -e FIELDKIT_RATE_LIMIT=100000000 "$image" >/dev/null
ready=
for _ in $(seq 1 600); do
  if curl -sf http://127.0.0.1:8079/ready >/dev/null; then
    ready=$(echo "$(date +%s.%N) - $started" | bc | xargs printf '%.2f')
    break
  fi
  sleep 0.1
done
[ -n "$ready" ] || { docker logs "$name" >&2; echo "measure-limits: no answer on /ready" >&2; exit 1; }
sleep 5
rest=$(mib)

node "$root/scripts/measure-limits.mjs" measure http://127.0.0.1:8079 "$forms/measured.json" &
measuring=$!
peak=0
while kill -0 "$measuring" 2>/dev/null; do
  peak=$(echo "a=$(mib); if (a > $peak) a else $peak" | bc)
done
wait "$measuring"

jq -n --arg image "$image" \
  --argjson size "$(docker image inspect -f '{{.Size}}' "$image" | awk '{ printf "%.1f\n", $1 / 1000000 }')" \
  --argjson ready "$ready" --argjson rest "$rest" --argjson peak "$peak" \
  --slurpfile measured "$forms/measured.json" \
  '{machine: "GitHub ubuntu-latest runner: 4 vCPU, 16 GB", measured: (now | todate),
    image: {image: $image, megabytes: $size}, startSeconds: $ready,
    memoryMiB: {atRest: $rest, underLoad: $peak}} + $measured[0]' > "$out"
echo "measure-limits: written to $out"
jq -c '{image, startSeconds, memoryMiB, submissions}' "$out"
