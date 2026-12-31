import os
from pathlib import Path

out = Path(os.environ.get("REPORT", "."))
out.mkdir(exist_ok=True)
(out / "Tree-separation.html").write_text(
    Path("boundary.html")
    .read_text()
    .replace("__JS__", Path("boundary.js").read_text())
    .replace("__DATA__", Path("gallery.json").read_text())
)
