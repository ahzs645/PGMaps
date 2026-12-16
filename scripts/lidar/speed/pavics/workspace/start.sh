#!/bin/sh
set -eu
cd "$(dirname "$0")"
export PATH=/opt/conda/envs/birdy/bin:$PATH
export OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1 OMP_NUM_THREADS=1 GDAL_NUM_THREADS=1 PROJ_NETWORK=OFF
export PYTHONNOUSERSITE=1
umask 077
export PYTHONPATH="$PWD"
entry="${1:-parallel.py}"
if [ "$entry" = parallel.py ]; then entry="releases/ahead-3wj3bm8l/app/parallel.py"; fi
exec /opt/conda/envs/birdy/bin/python -Bu "$entry"
