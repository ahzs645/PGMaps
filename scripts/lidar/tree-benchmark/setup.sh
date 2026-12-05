#!/usr/bin/env bash
# Builds one stage of the tree-method benchmark's environments on a Colab VM (Ubuntu 24.04, CUDA 13
# driver). Each stage is idempotent, writes /content/tb/done/<stage>, and keeps a tarball of its
# environment on Drive (DRIVE_ENVS) so a later VM restores it instead of building it again.
#
#   bash setup.sh base     R (lidR, ForestTools), system compilers, micromamba, scoring Python
#   bash setup.sh satv2    SegmentAnyTreeV2 at 40f82a8: Python 3.10, torch 2.5.1 cu121, pointops
#   bash setup.sh legacy   torch 1.13.1 cu116 + MinkowskiEngine + mmdet3d: the stack ForestFormer3D
#                          and SCATR-ITS ship as Dockerfiles, rebuilt without Docker; then one copy
#                          for each with that repository's own file overrides
#   bash setup.sh treeiso  artemis_treeiso's PythonCpp version
set -euo pipefail
STAGE=$1
TB=/content/tb
export MAMBA_ROOT_PREFIX=/content/mamba
DRIVE_ENVS=${DRIVE_ENVS:-/content/drive/MyDrive/pgmaps-tree-benchmark/envs}
mkdir -p "$TB/done" "$TB/repos" "$TB/weights" "$MAMBA_ROOT_PREFIX/envs"
[ -f "$TB/done/$STAGE" ] && { echo "stage $STAGE already done"; exit 0; }
cd "$TB"
MM=/usr/local/bin/micromamba
ARCH="8.6"   # the L4 is 8.9; CUDA 11.6 cannot target it, and 8.6 code runs on any 8.x card

restore() {  # restore <env> : unpack a kept environment, or return 1
  local tar="$DRIVE_ENVS/$1.tar.zst"
  [ -f "$tar" ] || return 1
  echo "restoring $1 from $tar"
  tar -I zstd -xf "$tar" -C "$MAMBA_ROOT_PREFIX/envs"
}
keep() {  # keep <env> : put the built environment on Drive
  [ -d /content/drive/MyDrive ] || { echo "Drive not mounted: $1 not kept"; return 0; }
  mkdir -p "$DRIVE_ENVS"
  tar -I 'zstd -T0 -3' -cf "$DRIVE_ENVS/$1.tar.zst.part" -C "$MAMBA_ROOT_PREFIX/envs" "$1"
  mv "$DRIVE_ENVS/$1.tar.zst.part" "$DRIVE_ENVS/$1.tar.zst"
}

case "$STAGE" in
base)
  apt-get update -qq
  apt-get install -y -qq r-cran-lidr r-cran-foresttools r-cran-terra r-cran-sf r-cran-jsonlite \
    git-lfs gcc-11 g++-11 zstd cmake ninja-build libopenblas-dev > /dev/null
  git lfs install
  [ -x $MM ] || curl -Ls https://micro.mamba.pm/api/micromamba/linux-64/latest | tar -xj -C /usr/local bin/micromamba
  pip install -q 'laspy[lazrs]' rasterio pyproj shapely scipy geopandas psutil nvidia-ml-py fiona
  ;;

satv2)
  E=$MAMBA_ROOT_PREFIX/envs/satv2
  cd repos
  [ -d SegmentAnyTreeV2 ] || git clone -q https://github.com/SmartForest-no/SegmentAnyTreeV2
  cd SegmentAnyTreeV2 && git checkout -q 40f82a84b61d8b921ef19eecc0dbeec4bb49daa2 && git lfs pull
  sha256sum weights/*.pth
  if ! restore satv2; then
    $MM create -y -q -p "$E" -c nvidia/label/cuda-12.1.1 -c conda-forge python=3.10 cuda-toolkit=12.1
    export PATH=$E/bin:$PATH CUDA_HOME=$E TORCH_CUDA_ARCH_LIST="8.9" MAX_JOBS=12
    export NVCC_PREPEND_FLAGS="-ccbin /usr/bin/g++-11" CC=gcc-11 CXX=g++-11
    bash scripts/install.sh
    keep satv2
  fi
  "$E/bin/python" -m segmentanytreev2.check_install
  ;;

legacy)
  B=$MAMBA_ROOT_PREFIX/envs/legacy
  cd repos
  [ -d ForestFormer3D ] || git clone -q https://github.com/SmartForest-no/ForestFormer3D
  [ -d scatr_its ] || git clone -q https://github.com/ruoppa/scatr_its
  (cd scatr_its && git checkout -q b58cd5264453ead87ef0508c98097e9b82939660)
  (cd ForestFormer3D && git rev-parse HEAD > ../ForestFormer3D.commit)
  if ! restore ff3d || ! restore scatr; then
    [ -x "$B/bin/python" ] || $MM create -y -q -p "$B" -c nvidia/label/cuda-11.6.2 -c conda-forge python=3.10 cuda-toolkit=11.6 openblas
    export PATH=$B/bin:$PATH CUDA_HOME=$B TORCH_CUDA_ARCH_LIST="$ARCH" FORCE_CUDA=1 MAX_JOBS=12
    export NVCC_PREPEND_FLAGS="-ccbin /usr/bin/g++-11" CC=gcc-11 CXX=g++-11
    P="$B/bin/python -m pip install -q"
    $P typing-extensions==4.13.2 'setuptools<70' wheel
    $P torch==1.13.1+cu116 torchvision==0.14.1+cu116 --extra-index-url https://download.pytorch.org/whl/cu116
    $P --no-deps --no-build-isolation mmengine==0.7.3 mmdet==3.0.0 mmsegmentation==1.0.0 \
      git+https://github.com/open-mmlab/mmdetection3d.git@22aaa47fdb53ce1870ff92cb7e3f96ae38d17f61
    $P mmcv==2.0.0 -f https://download.openmmlab.com/mmcv/dist/cu116/torch1.13.0/index.html --no-deps
    # MinkowskiEngine: pip no longer passes --install-option, so build it with setup.py
    [ -d /content/src/MinkowskiEngine ] || git clone -q https://github.com/NVIDIA/MinkowskiEngine /content/src/MinkowskiEngine
    "$B/bin/python" -c "import MinkowskiEngine" 2>/dev/null || (cd /content/src/MinkowskiEngine && git checkout -q 02fc608bea4c0549b0a7b00ca1bf15dee4a0b228 &&
      "$B/bin/python" setup.py -q install --force_cuda --blas=openblas \
        --blas_include_dirs="$B/include" --blas_library_dirs="$B/lib")
    [ -d /content/src/pytorch_scatter ] || git clone -q https://github.com/rusty1s/pytorch_scatter /content/src/pytorch_scatter
    "$B/bin/python" -c "import torch_scatter" 2>/dev/null || (cd /content/src/pytorch_scatter && git checkout -q tags/2.0.9 && $P --no-build-isolation .)
    # The newest torch-sparse has no wheel for torch 1.13 (the Dockerfiles resolved this when it did).
    $P --only-binary :all: --no-deps "torch-sparse==0.6.17+pt113cu116" "pyg-lib==0.4.0+pt113cu116" \
      -f https://data.pyg.org/whl/torch-1.13.0+cu116.html
    $P torch-geometric==2.3.1
    $P --no-deps spconv-cu116==2.3.6 cumm-cu116==0.4.9 numpy==1.24.1 scipy==1.10.1 numba==0.57.0 \
      llvmlite==0.40.0 pccm==0.4.7 ccimport==0.4.2 pybind11==2.10.4 lark==1.1.5 Shapely==1.8.5 \
      addict==2.4.0 yapf==0.33.0 termcolor==2.3.0 rich==13.3.5 opencv-python-headless==4.7.0.72 \
      pycocotools==2.0.6 terminaltables==3.1.10 pandas==2.0.1 matplotlib==3.5.2 scikit-learn==1.2.2 \
      joblib==1.2.0 threadpoolctl==3.1.0 trimesh==3.21.6 open3d==0.17.0 plyfile==1.0.2 pyyaml==6.0.2 \
      tqdm==4.67.1 omegaconf==2.2.0 antlr4-python3-runtime==4.8 tabulate==0.9.0 pyquaternion==0.9.9 \
      pytz==2025.2 python-dateutil==2.8.2 pyparsing==3.0.9 cycler==0.11.0 kiwisolver==1.4.4 \
      cachetools==5.3.0 click==8.1.7 'laspy[lazrs]==2.5.4' lazrs termcolor markdown-it-py mdurl pygments \
      fonttools pillow six configargparse dash ipywidgets nbformat
    $P ninja  # spconv's pccm/ccimport import it at run time
    "$B/bin/python" -c "import torch_points_kernels.points_cuda" 2>/dev/null ||
      $P --no-deps --no-build-isolation --no-binary :all: torch-points-kernels==0.7.0
    $P --no-deps torch-cluster==1.6.1 -f https://data.pyg.org/whl/torch-1.13.1+cu116.html
    # ScanNet superpoint segmentator (ForestFormer3D)
    [ -d /content/src/segmentator ] || git clone -q https://github.com/Karbo123/segmentator /content/src/segmentator
    (cd /content/src/segmentator/csrc && git reset -q --hard 76efe46d03dd27afa78df972b17d07f2c6cfb696 &&
      mkdir -p build && cd build &&
      cmake .. -DCMAKE_PREFIX_PATH="$("$B/bin/python" -c 'import torch;print(torch.utils.cmake_prefix_path)')" \
        -DPYTHON_INCLUDE_DIR="$("$B/bin/python" -c 'import sysconfig;print(sysconfig.get_paths()["include"])')" \
        -DPYTHON_LIBRARY="$B/lib/libpython3.10.so" \
        -DCMAKE_INSTALL_PREFIX="$("$B/bin/python" -c 'import sysconfig;print(sysconfig.get_paths()["purelib"])')" > /dev/null &&
      make -s -j12 && make -s install)
    SP=$B/lib/python3.10/site-packages
    "$B/bin/python" -c "import torch, MinkowskiEngine, torch_points_kernels.points_cuda, torch_scatter, spconv, mmcv, mmdet3d; print('legacy ok', torch.__version__, torch.cuda.is_available())"
    # two copies, each with its own repository's file overrides
    rm -rf "$MAMBA_ROOT_PREFIX/envs/ff3d" "$MAMBA_ROOT_PREFIX/envs/scatr"
    cp -a "$B" "$MAMBA_ROOT_PREFIX/envs/ff3d"
    cp -a "$B" "$MAMBA_ROOT_PREFIX/envs/scatr"
    F=$MAMBA_ROOT_PREFIX/envs/ff3d/lib/python3.10/site-packages
    cp ForestFormer3D/replace_mmdetection_files/loops.py "$F/mmengine/runner/"
    cp ForestFormer3D/replace_mmdetection_files/base_model.py "$F/mmengine/model/base_model/"
    cp ForestFormer3D/replace_mmdetection_files/transforms_3d.py "$F/mmdet3d/datasets/transforms/"
    S=$MAMBA_ROOT_PREFIX/envs/scatr/lib/python3.10/site-packages
    cp scatr_its/overrides/loops.py scatr_its/overrides/log_processor.py "$S/mmengine/runner/"
    cp scatr_its/overrides/base_model.py "$S/mmengine/model/base_model/"
    cp scatr_its/overrides/transforms_3d.py "$S/mmdet3d/datasets/transforms/"
    (cd scatr_its && "$MAMBA_ROOT_PREFIX/envs/scatr/bin/python" -m pip install -q --no-build-isolation ./torch-graph-components)
    rm -rf "$B"
    keep ff3d
    keep scatr
  fi
  # the rest of each Dockerfile's pinned list (open3d needs plotly and dash; mmdet3d imports lyft), after a
  # restore as well: the kept archives were made before these were added
  for e in ff3d scatr; do
    "$MAMBA_ROOT_PREFIX/envs/$e/bin/python" -m pip install -q --no-deps -r "/content/tb/reqs-$e.txt"
    # mmengine's runner opens a tensorboard writer: its own dependencies, numpy held at its pin
    "$MAMBA_ROOT_PREFIX/envs/$e/bin/python" -m pip install -q future tensorboard==2.14.0 numpy==1.24.1 prettytable tenacity
  done
  ;;

treeiso)
  cd repos
  [ -d artemis_treeiso ] || git clone -q --recursive https://github.com/truebelief/artemis_treeiso
  (cd artemis_treeiso && git rev-parse HEAD > ../artemis_treeiso.commit)
  E=$MAMBA_ROOT_PREFIX/envs/treeiso
  if ! restore treeiso; then
    $MM create -y -q -p "$E" -c conda-forge python=3.11
    "$E/bin/python" -m pip install -q -r artemis_treeiso/PythonCpp/requirements.txt 'laspy[lazrs]' psutil ||
      "$E/bin/python" -m pip install -q 'laspy[lazrs]' 'numpy<2.0' scipy numpy-indexed scikit-image PyMaxflow pandas psutil
    keep treeiso
  fi
  "$E/bin/python" -c "import cut_pursuit_py" && echo "cut_pursuit_py ok" || echo "cut_pursuit_py missing: treeiso falls back to its pure-Python cut pursuit"
  ;;
*) echo "unknown stage $STAGE"; exit 2 ;;
esac
touch "$TB/done/$STAGE"
echo "stage $STAGE done"
