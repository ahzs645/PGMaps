#!/usr/bin/env bash
# Pretrained weights for ForestFormer3D (Zenodo 16742708, clean_forestformer.zip) and SCATR-ITS
# (ALS-XL-20-pts model and its superpoint generator, the README's Google Drive links). Kept on Drive.
set -euo pipefail
TB=/content/tb; K=/content/drive/MyDrive/pgmaps-tree-benchmark/weights
mkdir -p "$TB/weights/scatr" "$K"
FF=$TB/repos/ForestFormer3D/work_dirs
if [ ! -f "$FF/clean_forestformer/epoch_3000_fix.pth" ]; then
  [ -f "$K/clean_forestformer.zip" ] || curl -fL -o "$K/clean_forestformer.zip" \
    "https://zenodo.org/records/16742708/files/clean_forestformer.zip?download=1"
  echo "553d67379331966509076f3fbb409e57  $K/clean_forestformer.zip" | md5sum -c
  mkdir -p "$FF"; unzip -o -q "$K/clean_forestformer.zip" -d "$FF"
fi
find "$FF" -name "*.pth" | head
pip -q install gdown
for f in als20:1gUS0pkRwDZNrdb7Dlb9Z75zr8JQ6Bdld sp_als20:17iOASl4R_CKYIOmAjSzVOXK4j5aEsHrM; do
  n=${f%%:*}; id=${f#*:}
  [ -s "$K/$n.pth" ] || gdown -q "$id" -O "$K/$n.pth"
  cp -n "$K/$n.pth" "$TB/weights/scatr/$n.pth"
done
ls -la "$TB/weights/scatr"
