#!/usr/bin/env python3
"""Verify and print a local PGMaps project with PyQGIS 3.40.

The editable Publication map (or supplied template) produces figure.pdf and
figure.png. The optional Research figure is a separate, static SVG snapshot.
It is always checked when present. --research also prints it, unchanged by
--style or --template, as research-figure.pdf and research-figure.png.

Use only trusted local projects, styles and layouts. QGIS documents can contain
expressions and linked resources. No adjacent QPT or QML is loaded implicitly.
"""
import argparse
import json
import os
from pathlib import Path
import sys
from xml.etree import ElementTree
from zipfile import BadZipFile, ZipFile

os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")

from qgis.core import (
    Qgis, QgsApplication, QgsFeatureRequest, QgsLayoutExporter, QgsLayoutItemLabel,
    QgsLayoutItemLegend, QgsLayoutItemMap, QgsLayoutItemPicture, QgsLayoutItemScaleBar,
    QgsLayoutRenderContext, QgsMapLayer, QgsPathResolver, QgsPrintLayout, QgsProject,
    QgsRasterLayer, QgsReadWriteContext, QgsRenderContext, QgsVectorLayer,
)
from qgis.PyQt.QtXml import QDomDocument


def check_archive(path):
    """Check PGMaps' self-contained data and artwork before loading QGIS providers."""
    with ZipFile(path) as archive:
        names = archive.namelist()
        projects = [name for name in names if name.endswith(".qgs")]
        if len(projects) != 1 or len(names) != len(set(names)):
            raise ValueError("Expected one QGIS project with unique attachments.")
        root = ElementTree.fromstring(archive.read(projects[0]))
        for layer in root.findall("./projectlayers/maplayer"):
            source = layer.findtext("datasource", "")
            filename = source.removeprefix("attachment:")
            provider = {"ogr": ".geojson", "gdal": ".tif"}.get(layer.findtext("provider"))
            if (source == filename or filename not in names or Path(filename).name != filename
                    or Path(filename).suffix.lower() != provider):
                raise ValueError("Use a PGMaps export with attached GeoJSON and GeoTIFF layers.")
        pictures = root.findall('./Layouts/Layout[@name="Research figure"]/LayoutItem[@type="65640"]')
        if "research.svg" in names or pictures:
            if (len(pictures) != 1 or pictures[0].get("file") != "attachment:research.svg"
                    or "research.svg" not in names):
                raise ValueError("Research figure requires an attached research.svg.")
            # Only internal fragments and embedded local images belong in a PGMaps SVG.
            svg = ElementTree.fromstring(archive.read("research.svg"))
            if svg.tag != "{http://www.w3.org/2000/svg}svg":
                raise ValueError("Invalid research SVG.")
            links = ("#", "data:image/png;base64,", "data:image/jpeg;base64,")
            for node in svg.iter():
                if node.tag.split("}")[-1] in ("script", "foreignObject"):
                    raise ValueError("Expected a static research SVG.")
                for key, value in node.attrib.items():
                    if key.split("}")[-1] == "href" and not value.startswith(links):
                        raise ValueError("Research artwork cannot link to external files.")
        # QGIS rewrites the project XML. Compare attachment sizes and ZIP checksums.
        return {f.filename: (f.file_size, f.CRC) for f in archive.infolist()
                if f.filename.endswith((".geojson", ".tif", ".svg", ".txt", ".json"))}


def read_project(project, path):
    if not project.read(str(path)):
        raise ValueError(project.error() or f"Cannot open {path}")
    if not project.crs().isValid() or not project.mapLayer("pgmaps_result"):
        raise ValueError("Choose an exported PGMaps publication project.")


def layer_summary(project):
    summary = {}
    for key, layer in project.mapLayers().items():
        if not layer.isValid() or not layer.crs().isValid() or not layer.renderer():
            raise ValueError(f"Missing data, CRS or renderer for {key}")
        if isinstance(layer, QgsVectorLayer):
            size = layer.featureCount()
            if size <= 0:
                raise ValueError(f"No readable features in {key}")
        elif isinstance(layer, QgsRasterLayer):
            size = [layer.width(), layer.height()]
            if min(size) <= 0:
                raise ValueError(f"No pixels in {key}")
        else:
            raise ValueError(f"Unsupported layer {key}")
        summary[key] = {"crs": layer.crs().authid(), "size": size,
                        "renderer": layer.renderer().type()}
    return summary


def items(layout, kind):
    return [item for item in layout.items() if isinstance(item, kind)]


def check_layout(layout):
    if not layout or layout.pageCollection().pageCount() != 1:
        raise ValueError("Use a one-page layout.")
    maps = items(layout, QgsLayoutItemMap)
    if not maps or any(m.extent().isEmpty() or not m.layers() for m in maps):
        raise ValueError("The layout has an empty map frame or unresolved layers.")
    for item in items(layout, (QgsLayoutItemLegend, QgsLayoutItemScaleBar)):
        if item.linkedMap() not in maps:
            raise ValueError(f"Layout item {item.id()} has no linked map.")
        # A two-panel layout can load successfully with its two keys swapped.
        if isinstance(item, QgsLayoutItemLegend) and layout.customProperty("pgmaps/publication"):
            binding = {"legend": ("map", "pgmaps_result"),
                       "observations-key": ("observations", "pgmaps_observations")}.get(item.id())
            if binding:
                frame, layer = binding
                if (item.linkedMap().id() != frame or not item.model().rootGroup().findLayer(layer)
                        or layout.project().mapLayer(layer) not in item.linkedMap().layers()):
                    raise ValueError(f"The {item.id()} legend does not match the {frame} map.")
    frames = {m.id(): [layer.id() for layer in m.layers()] for m in maps}
    if not any("pgmaps_result" in layers for layers in frames.values()):
        raise ValueError("The result layer is missing from the layout.")
    relief = layout.project().mapLayer("pgmaps_relief")
    if relief and (not isinstance(relief, QgsRasterLayer) or relief.crs() != layout.project().crs()
                   or any(relief not in m.layers() for m in maps)):
        raise ValueError("The hillshade must be in the map CRS and bound to each frame.")
    return frames


def page_mm(layout):
    size = layout.pageCollection().page(0).pageSize()
    mm = layout.renderContext().measurementConverter().convert(size, Qgis.LayoutUnit.Millimeters)
    # QGIS serializes layout dimensions to six significant digits on save.
    return [float(f"{length:.6g}") for length in (mm.width(), mm.height())]


def check_research(project):
    layout = project.layoutManager().layoutByName("Research figure")
    if not layout:
        return None
    picture = layout.itemById("research-artwork")
    path = project.resolveAttachmentIdentifier("attachment:///research.svg")
    if (layout.pageCollection().pageCount() != 1 or not isinstance(picture, QgsLayoutItemPicture)
            or picture.picturePath() != path or picture.evaluatedPath() != path
            or picture.mode() != Qgis.PictureFormat.SVG or picture.isMissingImage()
            or not picture.isVisible() or picture.excludeFromExports()):
        raise ValueError("The Research figure has missing, hidden or unresolved SVG artwork.")
    page = layout.pageCollection().page(0)
    # Page scene bounds include a drop shadow, its own rectangle does not.
    if picture.rect() != page.rect() or picture.pos() != page.pos():
        raise ValueError("The research artwork does not cover its page.")
    dpi = layout.renderContext().dpi()
    if dpi != project.layoutManager().layoutByName("Publication map").renderContext().dpi():
        raise ValueError("The snapshot and editable map have different print resolutions.")
    return {"layout": layout.name(), "attachment": "research.svg", "pageMm": page_mm(layout),
            "layoutDpi": dpi}


def apply_layout(project, base, path):
    """Bind an existing single-map QPT, or a pair with map and observations IDs."""
    doc = QDomDocument()
    ok, message, line, _ = doc.setContent(path.read_bytes())
    if not ok or doc.documentElement().tagName() != "Layout":
        raise ValueError(f"Invalid QGIS print template at line {line}. {message}")
    layout = QgsPrintLayout(project)
    context = QgsReadWriteContext()
    context.setPathResolver(QgsPathResolver(str(path)))
    _, ok = layout.loadFromTemplate(doc, context)
    if not ok:
        raise ValueError("QGIS could not load the print template.")
    maps = items(layout, QgsLayoutItemMap)
    if len(maps) != 1 and (len(maps) != 2 or {m.id() for m in maps} != {"map", "observations"}):
        raise ValueError("Use a single map or two items named map and observations.")
    embedded = layout.customProperty("pgmaps/publication")
    if embedded and json.loads(embedded) != json.loads(base.customProperty("pgmaps/publication", "{}")):
        raise ValueError("Load PGMaps settings in the browser before applying a template for a different figure.")
    for frame in maps:
        src = base.itemById("map" if len(maps) == 1 else frame.id())
        if not isinstance(src, QgsLayoutItemMap):
            raise ValueError("Create a side-by-side PGMaps figure for a two-panel template.")
        frame.setFollowVisibilityPreset(False)
        frame.setKeepLayerStyles(False)
        frame.setKeepLayerSet(True)
        frame.setLayers(src.layers())
        frame.setCrs(src.crs())
        frame.zoomToExtent(src.extent())
        # Named map frames opt in to new grid spacing. Keep custom graticules
        # in other CRSs and the designer's line and label styling untouched.
        if not embedded and frame.id() in ("map", "observations"):
            for grid in frame.grids().asList():
                if not grid.enabled() or grid.units() != grid.MapUnit:
                    continue
                if grid.crs().isValid() and grid.crs() != frame.crs():
                    continue
                grid.setIntervalX(src.grid().intervalX())
                grid.setIntervalY(src.grid().intervalY())
                if grid.annotationFormat() == grid.Decimal:
                    grid.setAnnotationFormat(src.grid().annotationFormat())
                    grid.setAnnotationExpression(src.grid().annotationExpression())
                    if frame.sceneBoundingRect().left() < 0:
                        grid.setAnnotationDirection(grid.Vertical, grid.Left)
    primary = maps[0] if len(maps) == 1 else layout.itemById("map")
    layout.setReferenceMap(primary)
    for item in items(layout, (QgsLayoutItemLegend, QgsLayoutItemScaleBar)):
        # A fixed distance scale from a local template is misleading on a
        # wide longitude/latitude frame, where distance per degree varies.
        if isinstance(item, QgsLayoutItemScaleBar) and primary.crs().isGeographic() and not base.itemById("scale"):
            layout.removeLayoutItem(item)
            print("Omitted the template scale bar from the geographic companion map.", file=sys.stderr)
            continue
        if not item.linkedMap() or item.linkedMap() not in maps:
            item.setLinkedMap(primary)
        if not embedded and isinstance(item, QgsLayoutItemLegend):
            item.setAutoUpdateModel(True)
            item.setLegendFilterByMapEnabled(True)
            if item.id() == "legend":
                item.setTitle("")  # Live layer headings replace the previous variable.
        if not embedded and isinstance(item, QgsLayoutItemScaleBar) and item.id() == "scale":
            source = base.itemById("scale")
            if isinstance(source, QgsLayoutItemScaleBar) and item.segmentSizeMode() == Qgis.ScaleBarSegmentSizeMode.Fixed:
                item.setUnits(source.units())
                item.setUnitLabel(source.unitLabel())
                item.setUnitsPerSegment(source.unitsPerSegment())
                item.setNumberOfSegments(source.numberOfSegments())
                item.setNumberOfSegmentsLeft(source.numberOfSegmentsLeft())
    # Preserve native branding and design. These optional item IDs opt in to text replacement.
    for key in ("title", "method", "credit", "projection"):
        target = layout.itemById(key)
        if not isinstance(target, QgsLayoutItemLabel):
            continue
        originals = [item for item in items(base, QgsLayoutItemLabel)
                     if item.id() == key or item.id().startswith(key + "-")]
        if originals:
            target.setMode(QgsLayoutItemLabel.ModeFont)
            target.setText(" ".join(item.text() for item in sorted(originals, key=lambda t: t.pos().y())))
    layout.setName("Templated publication")
    if not project.layoutManager().addLayout(layout):
        raise ValueError("Could not add the template to this project.")
    if not embedded:
        print("Review fixed template text, symbols and legend spacing against the new data.", file=sys.stderr)
    return layout


def apply_style(project, path):
    layer = project.mapLayer("pgmaps_result")
    root = ElementTree.parse(path).getroot()
    vector = isinstance(layer, QgsVectorLayer)
    renderer = "renderer-v2" if vector else "pipe/rasterrenderer"
    if root.tag != "qgis" or root.find(renderer) is None:
        raise ValueError("Choose a QML with symbology for the result layer type.")
    if vector and root.get("geometry", layer.geometryType().name) != layer.geometryType().name:
        raise ValueError("The QML geometry does not match the result layer.")
    # Limit the import to rendering. Native styles can also include forms and actions.
    message, ok = layer.loadNamedStyle(str(path), categories=QgsMapLayer.Symbology | QgsMapLayer.Labeling)
    if not ok:
        raise ValueError(message or "Cannot apply the QML style.")
    if vector:
        # QGIS accepts a style with nonexistent fields, leaving a blank map.
        required = layer.renderer().usedAttributes(QgsRenderContext()) - {QgsFeatureRequest.ALL_ATTRIBUTES}
        missing = [name for name in sorted(required) if layer.fields().lookupField(name) < 0]
        if missing:
            raise ValueError(f"QML refers to missing columns: {', '.join(missing)}")
    else:
        # Discrete raster styles can load even when every valid value falls
        # outside their classes. Read the rendered ARGB pixels of this small
        # PGMaps analysis grid, independent of any visible context layers.
        block = layer.renderer().block(1, layer.extent(), layer.width(), layer.height())
        if not block or not block.isValid():
            raise ValueError("QGIS could not render this raster style.")
        if (block.dataType() in (Qgis.DataType.ARGB32, Qgis.DataType.ARGB32_Premultiplied)
                and not any(pixel >> 24 for pixel in memoryview(block.data()).cast("I"))):
            raise ValueError("QML makes every raster pixel transparent. Check the style's class breaks and band.")
    # A new classification invalidates the static percentage bars and
    # abbreviated node labels. Keep the live QGIS legend, with the new labels.
    for layout in project.layoutManager().layouts():
        if not layout.customProperty("pgmaps/publication"):
            continue
        for item in layout.items():
            name = item.id() if hasattr(item, "id") else ""
            if name.startswith("share-") or (name.startswith("bar-") and name != "bar-0"):
                layout.removeLayoutItem(item)
        for legend in items(layout, QgsLayoutItemLegend):
            node = legend.model().rootGroup().findLayer(layer.id())
            if node:
                for key in node.customProperties():
                    if key.startswith("legend/label-") or key == "legend/node-order":
                        node.removeCustomProperty(key)
                legend.model().refreshLayerLegend(node)
    print("QML applied to the result layer. Review the new legend, units and any reference panel.", file=sys.stderr)


def render(layout, out, dpi, stem="figure"):
    if dpi < 72 or dpi > 600:
        raise ValueError("Use --dpi 300 or --dpi 600 to set a print resolution.")
    layout.refresh()
    exporter = QgsLayoutExporter(layout)
    pdf = QgsLayoutExporter.PdfExportSettings()
    pdf.dpi = dpi
    pdf.forceVectorOutput = True
    pdf.textRenderFormat = Qgis.TextRenderFormat.AlwaysText
    pdf.flags |= QgsLayoutRenderContext.FlagLosslessImageRendering
    pdf.simplifyGeometries = False
    if exporter.exportToPdf(str(out / f"{stem}.pdf"), pdf) != QgsLayoutExporter.Success:
        raise ValueError("QGIS PDF export failed.")
    # A multi-panel preview has no single world transform. Save the rendered
    # page directly, without asking GDAL to add a georeference to the PNG.
    image = exporter.renderPageToImage(0, dpi=dpi)
    pixels = [image.width(), image.height()]
    if image.isNull() or any(abs(px - mm * dpi / 25.4) > 1 for px, mm in zip(pixels, page_mm(layout))):
        raise ValueError(f"Unexpected image dimensions for {layout.name()} at {dpi} dpi.")
    image.setDotsPerMeterX(round(dpi / 0.0254))
    image.setDotsPerMeterY(round(dpi / 0.0254))
    if not image.save(str(out / f"{stem}.png")):
        raise ValueError("QGIS PNG export failed.")
    return pixels


def run(project, args):
    attachments = check_archive(args.project)
    read_project(project, args.project.resolve())
    layout = project.layoutManager().layoutByName("Publication map")
    live_frames = check_layout(layout)
    research = check_research(project)
    if "research.svg" in attachments and not research:
        raise ValueError("QGIS could not load the Research figure layout.")
    if "hillshade.tif" in attachments and not project.mapLayer("pgmaps_relief"):
        raise ValueError("QGIS could not load the hillshade.")
    if not research and args.research:
        raise ValueError("No Research figure in this project. Omit --research for the live map alone.")
    if args.template:
        layout = apply_layout(project, layout, args.template.resolve())
    if args.style:
        apply_style(project, args.style.resolve())
    layers = layer_summary(project)
    name = layout.name()
    frames = check_layout(layout)
    layout_dpi = layout.renderContext().dpi()
    size = page_mm(layout)
    args.out.mkdir()
    # Re-open a fresh copy before rendering so broken data paths cannot pass on a cached map.
    destination = args.out.resolve() / "figure.qgz"
    if not project.write(str(destination)):
        raise ValueError(project.error() or "Cannot save the new QGIS project.")
    project.clear()
    if check_archive(destination) != attachments:
        raise ValueError("Project attachments changed after saving.")
    read_project(project, destination)
    if layer_summary(project) != layers:
        raise ValueError("Layer metadata changed after saving.")
    layout = project.layoutManager().layoutByName(name)
    if (check_layout(layout) != frames
            or check_layout(project.layoutManager().layoutByName("Publication map")) != live_frames):
        raise ValueError("The map frames lost layers on reloading.")
    if page_mm(layout) != size or layout.renderContext().dpi() != layout_dpi:
        raise ValueError("The layout dimensions or DPI changed after saving.")
    if check_research(project) != research:
        raise ValueError("The Research figure changed after saving.")
    dpi = args.dpi or round(layout_dpi)
    report = {"qgis": Qgis.QGIS_VERSION, "layout": name, "dpi": dpi,
              "crs": project.crs().authid(), "layers": layers, "frames": frames,
              "pageMm": size, "pngPixels": render(layout, args.out, dpi)}
    if research:
        if args.research:
            snapshot = project.layoutManager().layoutByName("Research figure")
            resolution = args.dpi or round(research["layoutDpi"])
            research["dpi"] = resolution
            research["pngPixels"] = render(snapshot, args.out, resolution, "research-figure")
        report["research"] = research
    print(json.dumps(report, indent=2, ensure_ascii=False))


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("project", type=Path, help="Trusted PGMaps export (.qgz)")
    parser.add_argument("--out", required=True, type=Path, help="New output directory")
    parser.add_argument("--template", type=Path, help="Trusted QGIS print layout (.qpt)")
    parser.add_argument("--style", type=Path, help="Trusted result layer style (.qml)")
    parser.add_argument("--research", action="store_true", help="Also print the original SVG snapshot")
    parser.add_argument("--dpi", type=int, choices=(300, 600), help="Override print DPI for both exports")
    args = parser.parse_args()
    app = QgsApplication([], False)
    app.initQgis()
    project = QgsProject.instance()
    try:
        run(project, args)
    except (ValueError, OSError, BadZipFile, ElementTree.ParseError) as error:
        parser.error(str(error))
    finally:
        project.clear()
        app.exitQgis()


if __name__ == "__main__":
    main()
