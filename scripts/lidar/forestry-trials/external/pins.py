"""Validate the Python sources read by the external inference adapters."""

import hashlib
import json
from pathlib import Path


def verify_source(project):
    paths = json.loads(Path(__file__).with_name("source-pins.json").read_text())
    relevant = {k: v for k, v in paths.items() if k.startswith(project + "/")}
    if not relevant:
        raise ValueError(project)
    for name, digest in relevant.items():
        if hashlib.sha256(Path(name).read_bytes()).hexdigest() != digest:
            raise ValueError(f"Unrecognized source {name}")
