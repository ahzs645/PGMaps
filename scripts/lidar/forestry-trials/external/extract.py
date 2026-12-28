"""Drop MMEngine training history before loading. Only call torch.load in weights-only mode."""

import pickletools
import sys
import zipfile

for key in sys.argv[1:]:
    with (
        zipfile.ZipFile(
            zipfile.ZipFile("forest.pt").open("clean_forestformer/epoch_3000_fix.pth")
            if key == "FF"
            else key + ".pt"
        ) as original,
        zipfile.ZipFile(key + "-inference.pt", "w") as stripped,
    ):
        name = original.namelist()[0]
        prefix = name.rsplit("/", 1)[0] + "/"
        data = original.read(name)
        assert data[:2] == b"\x80\x02"
        ids = []
        for op, arg, p in pickletools.genops(data):
            if op.name == "BINUNICODE" and arg == "message_hub":
                stripped.writestr(name, data[:p] + b"u.")
                break
            if op.name == "BINUNICODE" and arg.isdigit():
                ids.append(int(arg))
        else:
            raise ValueError("Training history missing")
        for n in original.namelist()[1:]:
            tail = n[len(prefix) :]
            if tail in ("version", "byteorder") or (
                tail.startswith("data/") and int(tail[5:]) <= max(ids)
            ):
                stripped.writestr(n, original.read(n))
        print(key, len(ids), max(ids))
