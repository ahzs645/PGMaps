"""Replay three PGMaps crops on CUDA in the upstream SegmentAnyTree image.

Start a fresh interpreter for each model. Only verified public release files
and the pinned raw cylinder returns enter the isolated job.
"""

import hashlib
import json
import random
import statistics
import sys
import tempfile
import time
import urllib.request
import zipfile
from pathlib import Path
from types import SimpleNamespace

import numpy as np

PUBLIC = (
    "https://raw.githubusercontent.com/ahzs645/PGMaps/"
    "73ba4128858588f61c18c6bca5ef06aa3011ba94/docs/research/hf-tree-model-tests/cpu-results/"
)
SAT = "a3561ed8447bbb7938f059ba65a3e9c97d6e2ee9"
FORA = "5fe600ae8f2fe913ae8740f475f0261a702f2a72"
PLOTS = {
    "crown-85": [512782.0002032271, 5971326.000291238, 696.0],
    "crown-1": [511797.0003139643, 5971101.000653594, 774.05],
    "crown-3146-north": [512410.00027691113, 5971362.000194025, 755.65],
}
MODELS = {
    "sat": (
        f"https://codeload.github.com/SmartForest-no/SegmentAnyTree/zip/{SAT}",
        "ae9ea270e9f6e300ef3e4e76ca4e0fa0993323005d8b1e4aa87c858ec85ea284",
        f"SegmentAnyTree-{SAT}",
        f"https://media.githubusercontent.com/media/SmartForest-no/SegmentAnyTree/{SAT}/model_file/PointGroup-PAPER.pt",
        "0b4d74b4644e37a16f59008ad0f5c62894fc4d2d906f3abd803bbfc5b5dd803a",
        {
            "crown-85": "4563c762143e2e9e53eda72cc24d1ccc9838dbcddb8ce5baeb1219850718feaa",
            "crown-1": "81b33e9b72bd8b67e6c7e55060e084e7bb5c468f948e9da0b41ee19172304fd0",
            "crown-3146-north": "336d790b5514d1c5ba24e3d12833ce2a9397078b010a6bf9c3c42713e7af21fb",
        },
    ),
    "forainet": (
        f"https://codeload.github.com/prs-eth/ForAINet/zip/{FORA}",
        "776b51c8c7a3d60ee2677bba82e5cd39854531b22c77b44b5411316c6016ba05",
        f"ForAINet-{FORA}/PointCloudSegmentation",
        "https://dl.dropboxusercontent.com/scl/fi/mv4nxe60cco86fd2u9f3z/PointGroup-PAPER.pt?rlkey=ua6093kehk0youpo8g3a6g0nm",
        "97c03ce81621dc4193e55d2ca2294861b1f4421c94d192799e5fe031f9d35861",
        {
            "crown-85": "f91f2bcafb83210e0f701bc94e20f471db73a367811560a437fee65c9a75bbb3",
            "crown-1": "a919bf452796a8f724a5c72f6c204d46a6c94098c7ff0e374983207d48671d09",
            "crown-3146-north": "8b414148f2afe666fdd5e92a8f06aa2772e6bdb8685edf14768bffc9566b2352",
        },
    ),
}


def fetch(path, url, digest):
    h = hashlib.sha256()
    with urllib.request.urlopen(url, timeout=90) as src, path.open("wb") as dst:
        for block in iter(lambda: src.read(4 * 1024 * 1024), b""):
            dst.write(block)
            h.update(block)
    if h.hexdigest() != digest:
        raise ValueError(f"Unexpected digest for {path.name}")
    return path


def inputs(path, plot):
    with np.load(path, allow_pickle=False) as data:
        xyz = (data["xyz"] - PLOTS[plot]).astype("float32")
        return xyz, data["source_rows"]


class SerialPool:
    """Preserve the upstream clustering worker without forking from CUDA."""

    def __init__(self, **kwargs):
        pass

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False

    def map(self, fn, items):
        return list(map(fn, items))


def prepare(path):
    # Match the input device for intermediate arrays in the two upstream versions.
    root = path / "torch_points3d/models/panoptic"
    fixes = {
        "PointGroup3heads.py": [
            (
                "torch.arange(0, N)",
                "torch.arange(0, N, device=predicted_labels.device)",
            ),
            (
                "torch.ones(predicted_labels.shape[0], dtype=torch.bool)",
                "torch.ones(predicted_labels.shape[0], dtype=torch.bool, device=predicted_labels.device)",
            ),
            (
                "torch.ones(cluster.shape[0])",
                "torch.ones(cluster.shape[0], device=cluster.device)",
            ),
        ],
        "structure_3heads.py": [
            (
                "torch.ones(len(cluster)).cuda()",
                "torch.ones(len(cluster), device=cluster.device)",
            ),
            (
                "torch.zeros(n_prop, self.semantic_logits.shape[0])",
                "torch.zeros(n_prop, self.semantic_logits.shape[0], device=self.semantic_logits.device)",
            ),
        ],
    }
    for name, replacements in fixes.items():
        file = root / name
        code = file.read_text()
        for old, new in replacements:
            if old not in code:
                raise ValueError(f"Unexpected source in {name}")
            code = code.replace(old, new)
        file.write_text(code)


def run(key, work):
    import torch

    if not torch.cuda.is_available():
        raise RuntimeError("CUDA required")
    torch.set_num_threads(2)
    print(
        json.dumps(
            dict(
                model=key,
                device=torch.cuda.get_device_name(),
                torch=torch.__version__,
                cuda=torch.version.cuda,
            )
        ),
        flush=True,
    )
    url, digest, root, weights, weight_sha, hashes = MODELS[key]
    with zipfile.ZipFile(fetch(work / "model.zip", url, digest)) as archive:
        archive.extractall(work)
    prepare(work / root)
    sys.path.insert(0, str(work / root))
    from omegaconf import OmegaConf
    from sklearn.metrics import adjusted_rand_score
    from torch_geometric.data import Data
    from torch_points3d.core.data_transform import (
        GridSampling3D,
        instantiate_transforms,
    )
    from torch_points3d.models.model_factory import instantiate_model
    from torch_points3d.utils import hdbscan_cluster, meanshift_cluster

    meanshift_cluster.multiprocessing = SimpleNamespace(Pool=SerialPool)
    hdbscan_cluster.multiprocessing = SimpleNamespace(Pool=SerialPool)
    checkpoint = torch.load(
        fetch(work / "weights.pt", weights, weight_sha), map_location="cpu"
    )
    config = OmegaConf.create(checkpoint["run_config"])
    props = dict(checkpoint["dataset_properties"])
    props.setdefault(
        "thing_classes",
        [i for i in range(props["num_classes"]) if i not in props["stuff_classes"]],
    )
    model = instantiate_model(config, SimpleNamespace(**props))
    model.load_state_dict(checkpoint["models"]["latest"], strict=True)
    del checkpoint
    print("Strict load OK", key, weight_sha, flush=True)
    coords = []
    model.Backbone.up_modules[-1].register_forward_hook(
        lambda _m, _i, output: coords.append(output.C.detach())
    )
    crops = {}
    for plot in PLOTS:
        name = f"{key}-{plot}-points.npz"
        xyz, rows = inputs(fetch(work / name, PUBLIC + name, hashes[plot]), plot)
        # Sampling a cylinder directly can select different points near its edge
        # than cutting a cylinder from a sampled, buffered plot. Both devices
        # get clones of this single preparation, never archived predictions.
        random.seed(2022)
        torch.manual_seed(2022)
        np.random.seed(2022)
        data = Data(pos=torch.from_numpy(xyz), origin_id=torch.from_numpy(rows))
        data = GridSampling3D(
            float(config.data.first_subsampling), mode=str(config.data.mode)
        )(data)
        data = instantiate_transforms(config.data.test_transform)(data)
        ids = data.origin_id.numpy()
        if len(np.unique(ids)) != len(ids) or not np.isin(ids, rows).all():
            raise ValueError("Invalid source row mapping")
        data.batch = torch.zeros(len(ids), dtype=torch.long)
        crops[plot] = (data, len(rows))

    gpu = {}
    for device in ("cuda", "cpu"):
        model = model.to(torch.device(device)).eval()
        for plot, (source, count) in crops.items():
            ids = source.origin_id.numpy()
            expected = torch.cat(
                [source.batch[:, None].int(), source.coords.int()], dim=1
            )
            timings = []
            if device == "cuda":
                torch.cuda.reset_peak_memory_stats()
            for _ in range(4):
                random.seed(2022)
                torch.manual_seed(2022)
                np.random.seed(2022)
                data = source.clone()
                coords.clear()
                if device == "cuda":
                    torch.cuda.synchronize()
                start = time.perf_counter()
                with torch.no_grad():
                    model.input = data.to(device)
                    model.raw_pos = model.input.pos
                    model.forward(epoch=int(model.opt.prepare_epoch) + 1)
                    result = model.output
                    if (
                        result.semantic_logits.device.type != device
                        or not torch.isfinite(result.semantic_logits).all()
                    ):
                        raise ValueError("Invalid logits or device")
                    _, groups = result.get_instances(
                        nms_threshold=0.3, min_cluster_points=100, min_score=0.6
                    )
                    sem = result.semantic_logits.argmax(1).cpu().numpy()
                    labels = np.full(len(ids), -1, dtype=np.int32)
                    for i, cluster in enumerate(groups or []):
                        labels[cluster.cpu().numpy()] = i
                if device == "cuda":
                    torch.cuda.synchronize()
                timings.append(round(time.perf_counter() - start, 5))
                if len(coords) != 1 or not torch.equal(coords[0].cpu(), expected):
                    raise ValueError("Backbone coordinate mismatch")
                np.testing.assert_array_equal(data.origin_id.cpu().numpy(), ids)
            stats = dict(
                model=key,
                plot=plot,
                backend=device,
                returns=count,
                representatives=len(ids),
                rows_sha256=hashlib.sha256(ids.tobytes()).hexdigest(),
                warmup_s=timings[0],
                times_s=timings[1:],
                median_s=statistics.median(timings[1:]),
                instances=len(groups or []),
                assigned=int((labels >= 0).sum()),
            )
            if device == "cuda":
                gpu[plot] = (sem, labels)
                stats.update(
                    peak_mib=round(torch.cuda.max_memory_allocated() / 2**20, 2)
                )
            else:
                gpu_sem, gpu_inst = gpu[plot]
                both = (labels >= 0) & (gpu_inst >= 0)
                ari = (
                    adjusted_rand_score(labels[both], gpu_inst[both])
                    if both.sum() > 1
                    else None
                )
                stats.update(
                    semantic_matches=int((sem == gpu_sem).sum()),
                    both=int(both.sum()),
                    ari=ari,
                )
            print(json.dumps(stats, allow_nan=False), flush=True)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        run(sys.argv[1], Path(tmp))
