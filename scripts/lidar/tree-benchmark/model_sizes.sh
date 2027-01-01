#!/usr/bin/env bash
# Size of each 3D tree model's released weights: file bytes, parameter count, and how much of the file is
# the weights rather than the optimizer state saved with them. Fetches the same weights the benchmark ran
# (SegmentAnyTreeV2 at 40f82a8 by git LFS, ForestFormer3D from Zenodo 16742708, SCATR-ITS ALS-XL-20 and its
# superpoint generator from the README's Drive links) into $W on the VM; prints one JSON line per file.
# Needs no GPU. bash model_sizes.sh [W]   (default /content/msize)
set -euo pipefail
W=${1:-/content/msize}; mkdir -p "$W"; cd "$W"
command -v git-lfs >/dev/null || apt-get -qq install -y git-lfs >/dev/null
git lfs install >/dev/null
[ -d SegmentAnyTreeV2 ] || GIT_LFS_SKIP_SMUDGE=1 git clone -q https://github.com/SmartForest-no/SegmentAnyTreeV2
(cd SegmentAnyTreeV2 && git checkout -q 40f82a84b61d8b921ef19eecc0dbeec4bb49daa2 && git lfs pull -I "weights/*")
[ -f clean_forestformer.zip ] || curl -fsSL -o clean_forestformer.zip \
  "https://zenodo.org/records/16742708/files/clean_forestformer.zip?download=1"
echo "553d67379331966509076f3fbb409e57  clean_forestformer.zip" | md5sum -c --quiet
mkdir -p ff3d && unzip -o -q clean_forestformer.zip -d ff3d
pip -q install gdown mmengine >/dev/null 2>&1   # mmengine: the OneFormer3D checkpoints pickle its objects
[ -s als20.pth ] || gdown -q 1gUS0pkRwDZNrdb7Dlb9Z75zr8JQ6Bdld -O als20.pth
[ -s sp_als20.pth ] || gdown -q 17iOASl4R_CKYIOmAjSzVOXK4j5aEsHrM -O sp_als20.pth
python3 - <<'PY'
import glob, json, os, torch
def nbytes(o):
    if torch.is_tensor(o): return o.numel() * o.element_size()
    if isinstance(o, dict): return sum(nbytes(v) for v in o.values())
    if isinstance(o, (list, tuple)): return sum(nbytes(v) for v in o)
    return 0
files = sorted(glob.glob("SegmentAnyTreeV2/weights/*.pth")) + ["als20.pth", "sp_als20.pth",
                                                                 "ff3d/clean_forestformer/epoch_3000_fix.pth"]
for f in files:
    ck = torch.load(f, map_location="cpu", weights_only=False)
    sd = ck.get("state_dict", ck) if isinstance(ck, dict) else ck
    learned = {k: v for k, v in sd.items() if torch.is_tensor(v) and v.is_floating_point()
               and not any(s in k for s in ("running_mean", "running_var"))}
    print(json.dumps({"file": f, "file_bytes": os.path.getsize(f),
                      "params": sum(v.numel() for v in learned.values()), "weights_bytes": nbytes(sd),
                      "saved_besides": {k: nbytes(v) for k, v in ck.items() if k != "state_dict"},
                      "largest": sorted(((v.numel(), k, list(v.shape)) for k, v in learned.items()),
                                        reverse=True)[:2]}))
PY
