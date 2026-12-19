import hashlib
import shutil
import urllib.request
from pathlib import Path

models = {
    "sat": (
        "segment-any-tree.for-instance.nibio",
        "965d6be3b9aec87f594d61b540d003af7a498d88",
    ),
    "fora": (
        "forainet.for-instance.prs-eth",
        "ce1571ecd9442652ea3e6d325440d2a1cbb8c459",
    ),
}
for key, (name, rev) in models.items():
    url = (
        "https://huggingface.co/torch-pointcloud/"
        + name
        + "/resolve/"
        + rev
        + "/model.safetensors"
    )
    p = Path(key + ".safetensors")
    with urllib.request.urlopen(url, timeout=90) as f, p.open("wb") as g:
        shutil.copyfileobj(f, g)
    print(key, p.stat().st_size, hashlib.sha256(p.read_bytes()).hexdigest(), flush=True)
