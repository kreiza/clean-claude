#!/usr/bin/env bash
# Pilot: every task of a repo, both arms, N reps; arms of one rep run in parallel.
set -u
repo=$1; reps=${2:-2}
cd "$(dirname "$0")/.."
for task in $(cd bench/tasks/$repo && ls -d */ | tr -d /); do
  for rep in $(seq 1 $reps); do
    node bench/run.mjs $repo $task without $rep & node bench/run.mjs $repo $task with $rep & wait
  done
  node bench/judge.mjs $repo $task
done
node bench/report.mjs
