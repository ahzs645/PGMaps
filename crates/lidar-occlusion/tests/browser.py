"""Optional offline smoke test. Requires Python Playwright and Chromium."""

import json
import os
from pathlib import Path
from shutil import which

from playwright.sync_api import sync_playwright

html = Path(__file__).resolve().parents[1] / "dist" / "pgmaps-occlusion.html"
with sync_playwright() as playwright:
    browser = playwright.chromium.launch(
        executable_path=os.getenv("CHROMIUM_PATH") or which("chromium")
    )
    page = browser.new_context(offline=True, accept_downloads=True).new_page()
    page.set_content(html.read_text(encoding="utf-8"))
    page.locator("#result").wait_for(state="visible")
    assert page.locator("#coverage").inner_text() == "23,040 / 23,040"
    page.locator("#top").click()
    page.locator("#slice").press("ArrowRight")
    assert page.locator("#position").inner_text() == "Z = 10.25 m"
    page.locator("#side").click()
    for button, rows in [("track", 64), ("beams", 23040), ("voxels", 128 * 32 * 60)]:
        with page.expect_download() as saved:
            page.locator("#" + button).click()
        content = Path(saved.value.path()).read_text()
        if button == "voxels":
            cells = json.loads(content)["cells"]
            assert len(cells) == rows and set(cells) == {0, 1, 2, 3}
        else:
            assert len(content.splitlines()) == rows + 1
    page.locator("#file").set_input_files(
        {"name": "invalid.laz", "mimeType": "application/octet-stream", "buffer": b"oops"}
    )
    page.get_by_text("Choose a valid LAS", exact=False).wait_for()
    assert page.locator("#result").is_hidden()
    browser.close()
    print("Offline demo, slice controls, exports and invalid-file handling passed")
