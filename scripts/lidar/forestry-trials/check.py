import os
from pathlib import Path

import fitz
from playwright.sync_api import sync_playwright

dest = Path(os.environ["REPORT"])
with sync_playwright() as pw:
    b = pw.chromium.launch(
        executable_path="/usr/bin/chromium",
        headless=True,
        args=["--no-sandbox", "--disable-dev-shm-usage"],
    )
    p = b.new_page(viewport={"width": 1220, "height": 980})
    errors = []
    requests = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.on("request", lambda r: requests.append(r.url))
    p.set_content((dest / "Gaffney-inventory-trials.html").read_text())
    print(errors, flush=True)
    p.emulate_media(media="print")
    p.evaluate("drawClouds()")
    clearance = p.evaluate(
        "Array.from(document.querySelectorAll('article'),a=>Math.round(a.getBoundingClientRect().bottom-a.querySelector('footer').getBoundingClientRect().bottom))"
    )
    print("bottoms", clearance)
    assert min(clearance) > 4
    p.pdf(
        path=dest / "Gaffney-inventory-trials.pdf",
        print_background=True,
        prefer_css_page_size=True,
    )
    p.emulate_media(media="screen")
    p.evaluate("drawClouds()")
    p.locator("#p2").screenshot(path=dest / "Gaffney-tree-review.png")
    p.locator("button.tree").first.click()
    assert p.locator("button.tree").first.get_attribute("aria-pressed") == "true"
    p.locator("button.tree").first.click()
    for j in range(4):
        p.select_option("#example", str(j))
        p.evaluate("drawClouds()")
        assert p.locator("canvas").count() == 6
        if j == 1:
            p.locator("#p2").screenshot(path=dest / "Lower-crown-gain.png")
        p.click("#spin")
        p.click("#above")
        p.click("#front")
    for x in p.locator("#method1 option").evaluate_all("os=>os.map(o=>o.value)"):
        p.select_option("#method1", x)
    p.check("#solo")
    p.click("#preset")
    p.set_viewport_size({"width": 398, "height": 780})
    p.evaluate("drawClouds()")
    widths = p.evaluate("[document.documentElement.scrollWidth,innerWidth]")
    print("mobile widths", widths)
    assert widths[0] == widths[1]
    print("errors", errors, "requests", requests)
    assert not errors and not requests
    b.close()
doc = fitz.open(dest / "Gaffney-inventory-trials.pdf")
print("pages", len(doc))
assert len(doc) == 8
for i, page in enumerate(doc):
    print(i, len(page.get_text()), page.get_text().splitlines()[-1])
    page.get_pixmap(matrix=fitz.Matrix(0.65, 0.65)).save("render" + str(i) + ".png")
