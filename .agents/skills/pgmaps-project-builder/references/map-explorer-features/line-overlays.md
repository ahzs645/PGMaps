# `line-overlays`

Use `src/maps/project-explorer/features/LineOverlaysFeature.tsx` for independently
switchable reference networks below the points. The array determines drawing
order from bottom to top. See `public/data/projects/iea-data-centres.json`.

```json
{
  "type": "line-overlays",
  "title": "Infrastructure",
  "layers": [
    { "id": "grid", "format": "vector", "tiles": "https://openinframap.org/tiles/{z}/{x}/{y}.pbf", "sourceLayer": "power_line", "minimum": { "field": "voltage", "value": 110 }, "label": "Power", "color": "#d7971f", "credit": "OpenInfraMap © OSM contributors", "visible": true },
    { "id": "terrestrial", "format": "geojson", "data": "/data/projects/iea-data-centres/terrestrial.geojson.gz", "label": "Terrestrial fibre", "color": "#bd4b67", "credit": "ITU Broadband Maps", "visible": true }
  ]
}
```

Use unique lowercase IDs, six-digit hex colours and source credits. GeoJSON
needs a nonempty LineString or MultiLineString collection. Vector tiles need
an HTTPS XYZ URL, layer name and inclusive numeric minimum in source units.
Check actual drawn lines at more than one zoom and exercise off/on retry.
