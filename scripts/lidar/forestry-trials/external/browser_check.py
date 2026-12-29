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
    p.set_content((out / "BC-model-review.html").read_text())
    assert p.locator("#model2").input_value() == "SCFI"
    assert "4 / 4 matched" in p.locator("#panes").inner_text()
    p.click('[data-key="3"]')
    p.select_option("#mode", "error")
    assert "428 kept" in p.locator("#summary").inner_text()
    p.locator("#capture").screenshot(path=out / "Tree-46-review.png")
    p.click("#plan")
    assert p.evaluate("el") == 90
    p.click("#reset")
    p.select_option("#sample", "other12")
    assert p.locator("#scores tbody tr").count() == 13
    p.select_option("#sample", "all")
    for i in range(p.locator("#tabs button").count()):
        p.click(f'[data-scene="{i}"]')
        assert p.locator("canvas").count() == 3
        p.evaluate("gc()")
    for m in p.locator("#model2 option").evaluate_all("os=>os.map(o=>o.value)"):
        p.select_option("#model2", m)
        p.evaluate("gc()")
    p.set_viewport_size({"width": 390, "height": 830})
    p.evaluate("draw()")
    assert p.evaluate("document.documentElement.scrollWidth===innerWidth")
    print(
        "Verified all scenes, methods, scores, isolation, plan view and mobile width.",
        errors,
        requests,
    )
    assert not requests and not errors
    b.close()
