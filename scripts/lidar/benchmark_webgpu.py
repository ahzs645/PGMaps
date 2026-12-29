"""Bundle a standalone canopy benchmark or exercise it in isolated Chromium."""

import argparse
import base64
import gzip
import json
from pathlib import Path

import numpy as np

from benchmark_inputs import raster_inputs


def bundle(local):
    h = raster_inputs(local)
    codes = np.where(np.isfinite(h), 1 + (h > 2), 0).astype("u1")
    compressed = gzip.compress(codes.tobytes(), mtime=0)
    html = Path(__file__).with_suffix(".html").read_text()
    return html.replace("__GZIP_CELLS__", base64.b64encode(compressed).decode())


def test_browser(html, mode, executable, require_hardware=False):
    from playwright.sync_api import sync_playwright

    flags = {
        "default": [],
        "software": ["--enable-unsafe-webgpu", "--use-angle=swiftshader"],
        "vulkan": [
            "--enable-unsafe-webgpu",
            "--use-angle=vulkan",
            "--use-vulkan=native",
            "--enable-features=Vulkan",
            "--disable-vulkan-surface",
        ],
    }
    with sync_playwright() as pw:
        b = pw.chromium.launch(
            executable_path=executable, args=flags[mode], headless=True
        )
        try:
            page = b.new_page()
            # Secure context for WebGPU, served entirely by the test harness.
            page.route(
                "http://localhost:3000/**",
                lambda r: r.fulfill(body=html, content_type="text/html"),
            )
            page.goto("http://localhost:3000/")
            page.click("#start")
            page.wait_for_function(
                "!document.querySelector('#start').disabled", timeout=90000
            )
            output = page.locator("#report").inner_text()
            print(json.dumps({"chromium": b.version, "mode": mode}), flush=True)
            print(output, flush=True)
            report = json.loads(output)
            if report.get("valid") != 2174482:
                raise ValueError("Missing coverage result")
            with page.expect_download() as download:
                page.click("#save")
            if json.loads(download.value.path().read_text()) != report:
                raise ValueError("Downloaded report differs from screen")
            if require_hardware and report["adapter_type"] != "hardware":
                raise RuntimeError("No verified hardware WebGPU adapter")
        finally:
            b.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--inputs", type=Path)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--run", choices=["default", "vulkan", "software"])
    parser.add_argument("--chromium")
    parser.add_argument("--require-hardware", action="store_true")
    args = parser.parse_args()
    if not (args.output or args.run):
        parser.error("Select --output and/or --run")
    if args.require_hardware and not args.run:
        parser.error("--require-hardware needs --run")
    document = bundle(args.inputs)
    if args.output:
        args.output.write_text(document)
    if args.run:
        test_browser(document, args.run, args.chromium, args.require_hardware)
