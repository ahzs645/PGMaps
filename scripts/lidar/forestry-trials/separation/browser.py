import os
from pathlib import Path

from playwright.sync_api import sync_playwright

out = Path(os.environ.get("REPORT", "."))
with sync_playwright() as pw:
    b = pw.chromium.launch(
        executable_path="/usr/bin/chromium",
        headless=True,
        args=[
            "--no-sandbox",
            "--disable-dev-shm-usage",
            "--disable-gpu",
            "--js-flags=--expose-gc --max-old-space-size=110",
            "--no-zygote",
            "--single-process",
        ],
    )
    p = b.new_page(viewport={"width": 1240, "height": 1000})
    errors = []
    requests = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.on("request", lambda r: requests.append(r.url))
    p.set_content((out / "Tree-separation.html").read_text())
    assert not errors, errors
    p.emulate_media(media="print")
    for i, name in enumerate(
        ["Original-four", "Best-four", "Close-pair", "Failure", "Another-plot"]
    ):
        p.evaluate(f"switchCase({i});gc()")
        p.locator("#capture").screenshot(path=out / (name + ".png"))
        assert p.locator("canvas").count() == 3
        if i == 0:
            p.evaluate("az=0;el=90;draw()")
            p.locator("#capture").screenshot(path=out / "Overhead.png")
            p.evaluate(
                "az=t.angle;el=0;selected=3;get('mode').value='error';refresh();gc()"
            )
            p.locator("#capture").screenshot(path=out / "Tree-46.png")
    p.emulate_media(media="screen")
    p.evaluate("switchCase(0)")
    p.click("#plan")
    p.click("#side")
    p.click('[data-key="3"]')
    p.select_option("#mode", "error")
    assert "406" in p.locator("#summary").inner_text()
    p.click('[data-key="-1"]')
    p.select_option("#mode", "all")
    for m in p.locator("#model2 option").evaluate_all("os=>os.map(o=>o.value)"):
        p.select_option("#model2", m)
        p.evaluate("gc()")
    p.click("#reset")
    p.select_option("#sample", "all")
    for i in range(5):
        p.click(f'[data-scene="{i}"]')
    p.set_viewport_size({"width": 390, "height": 830})
    p.evaluate("draw()")
    assert p.evaluate("document.documentElement.scrollWidth===innerWidth")
    print("offline network requests", requests, "page errors", errors)
    assert not requests and not errors
    b.close()
