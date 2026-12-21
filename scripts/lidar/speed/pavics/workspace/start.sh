#!/bin/sh
set -eu
cd "$(dirname "$0")"
export PATH=/opt/conda/envs/birdy/bin:$PATH
export OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1 OMP_NUM_THREADS=1 GDAL_NUM_THREADS=1 PROJ_NETWORK=OFF
export PYTHONNOUSERSITE=1
umask 077
export PGMAPS_GUARDED_CM=1
export PGMAPS_CANOPY_BOUNDS=1
export PYTHONPATH="$PWD"
test "${1:-parallel.py}" = parallel.py || exit 2
entry=parallel.py
if [ "$entry" = parallel.py ]; then entry="releases/budget-gavfs334/app/parallel.py"; fi
exec /opt/conda/envs/birdy/bin/python -Bu "$entry"
