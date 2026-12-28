#!/usr/bin/env bash
set -eu
: "${EVIDENCE:?Set EVIDENCE to the extracted study evidence directory}"
: "${PREVIOUS:?Set PREVIOUS to the extracted study result directory}"
export OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1 OMP_NUM_THREADS=1
export PYTHONDONTWRITEBYTECODE=1
export PYTHONPATH="$EVIDENCE${PYTHONPATH:+:$PYTHONPATH}"
for script in bench stems fine learn split audit verify render; do
  python "$script.py"
done
