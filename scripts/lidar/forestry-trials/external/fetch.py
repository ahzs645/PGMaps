"""Fetch pinned research releases into a fresh local working directory, on request."""

import hashlib
import sys
import tarfile
import tempfile
from pathlib import Path
from urllib.request import urlopen

PROJECTS = {
    "TreeLearn": ("ecker-lab/TreeLearn", "fd240ce7caa4c444fe3418aca454dc578bc557d4"),
    "scatr_its": ("ruoppa/scatr_its", "b58cd5264453ead87ef0508c98097e9b82939660"),
    "ForestFormer3D": (
        "SmartForest-no/ForestFormer3D",
        "6a75c3735e4a4108d02ee944a8b93177f2360a4f",
    ),
    "SegmentAnyTreeV2": (
        "3dTrees-earth/SegmentAnyTreeV2",
        "48f417500948f51852500465d5ba405fad4635fe",
    ),
}
tree = "https://data.goettingen-research-online.de/api/access/datafile/:persistentId?persistentId=doi:10.25625/VPMPID/"
drive = "https://drive.usercontent.google.com/download?id={}&export=download&confirm=t"
WEIGHTS = {
    "IMHF3G": (
        tree + "IMHF3G",
        "5df2f92828f92755bc12e114eaebe83f7ecea94a74c25a6170b68844cc5e19bb",
    ),
    "TYZJ4E": (
        tree + "TYZJ4E",
        "513c98d44b5252bb215599b52cdc7a521ac376621738529ac79d0936b24ce1c6",
    ),
    "SCnet": (
        drive.format("1gUS0pkRwDZNrdb7Dlb9Z75zr8JQ6Bdld"),
        "d1492315e1d24e2af7a01ce0e6d7f82dc5c9eae8e1dadea09e7cc18540252c99",
    ),
    "SCsp": (
        drive.format("17iOASl4R_CKYIOmAjSzVOXK4j5aEsHrM"),
        "57f9becce1602b2ff6301541926e7c967921e831c8bb31b59051d22a1bdee492",
    ),
    "FInet": (
        drive.format("1LUM-W61I69oqs-Q6IXExqlc9_lEFuGAf"),
        "82fbbd819fa2ee9c207a81391e466fa57f72ec5cf74fe83a41477f46fc0afb10",
    ),
    "FIsp": (
        drive.format("127zVL7vuWYy3NZcLMr8a_78M-Lf5oqBc"),
        "feacf265f739e49f301b3c1c9291bc107936e24428b5a4b2b6aa25209f404405",
    ),
    "forest": (
        "https://zenodo.org/records/16742708/files/clean_forestformer.zip?download=1",
        "916ad481d2136a840f08a0aea983ece78866e8b659eb7e3b1027aefa21396ce0",
    ),
    "SAT2": (
        "https://media.githubusercontent.com/media/3dTrees-earth/SegmentAnyTreeV2/"
        + PROJECTS["SegmentAnyTreeV2"][1]
        + "/weights/segmentanytreev2_forinstance_v3.pth",
        "045e1ee817257f04592ee6857da6d1860ff9bb5e640b8b8f91c3184f2b1e7fb0",
    ),
}


def fetch(key):
    if key in PROJECTS:
        repo, rev = PROJECTS[key]
        root = Path(key)
        root.mkdir(exist_ok=False)
        url = "https://codeload.github.com/" + repo + "/tar.gz/" + rev
        with (
            urlopen(url, timeout=120) as res,
            tarfile.open(mode="r|gz", fileobj=res) as tar,
        ):
            for member in tar:
                if not member.isfile():
                    continue
                if (
                    not member.name.endswith((".py", ".md", ".yaml", ".txt"))
                    and "LICENSE" not in member.name
                ):
                    continue
                member.name = member.name.split("/", 1)[1]
                tar.extract(member, path=root, filter="data")
        (root / "commit").write_text(rev + "\n")
        return
    url, digest = WEIGHTS[key]
    path = Path(key + ".pt")
    if path.exists():
        with path.open("rb") as f:
            if hashlib.file_digest(f, "sha256").hexdigest() != digest:
                raise ValueError(key)
        return
    with tempfile.TemporaryDirectory(dir=".") as tmp:
        dest = Path(tmp) / path
        with urlopen(url, timeout=180) as res, dest.open("wb") as f:
            h = hashlib.sha256()
            while b := res.read(524288):
                h.update(b)
                f.write(b)
        if h.hexdigest() != digest:
            raise ValueError(f"Invalid payload for {key}")
        dest.rename(path)


if __name__ == "__main__":
    # SegmentAnyTreeV2 was added later. Name SegmentAnyTreeV2 and SAT2 to fetch it.
    frozen = [k for k in [*PROJECTS, *WEIGHTS] if k not in ("SegmentAnyTreeV2", "SAT2")]
    for key in sys.argv[1:] or frozen:
        print(key, flush=True)
        fetch(key)
