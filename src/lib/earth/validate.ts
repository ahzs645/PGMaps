import { child, enabled, numeric, value, type Xml } from './xml'

// Checks that matter for drawing and editing. A warning never deletes the offending
// XML. Full schema checks (including gx) are a separate export test.
export function checkElements(elements: Xml[], styles: Map<string, Xml>, warnings: Set<string>) {
  for (const el of elements) {
    switch (el.localName) {
      case 'altitudeMode':
        if (
          !['clampToGround', 'relativeToGround', 'absolute', 'clampToSeaFloor', 'relativeToSeaFloor'].includes(
            el.textContent?.trim() ?? '',
          )
        )
          warnings.add('Unknown altitude mode.')
        break
      case 'LineString':
      case 'Polygon':
      case 'Point':
      case 'LinearRing': {
        const mode = value(el, 'altitudeMode') || 'clampToGround'
        if (value(el, 'extrude') && enabled(value(el, 'extrude')) && mode.startsWith('clamp'))
          warnings.add('Extrusion has no effect on clamped geometry.')
        if (value(el, 'tessellate') && enabled(value(el, 'tessellate')) && !mode.startsWith('clamp'))
          warnings.add('Tessellation requires clamped geometry.')
        break
      }
      case 'LookAt':
        if (!value(el, 'range')) warnings.add('LookAt has no range.')
        break
      case 'styleUrl': {
        const ref = el.textContent?.trim()
        if (ref && !styles.has(ref)) warnings.add('Unresolved or external style reference.')
        break
      }
      case 'scale':
        if (!Number.isFinite(Number(el.textContent))) warnings.add('Invalid style scale.')
        break
      case 'Pair':
        if (!['normal', 'highlight'].includes(value(el, 'key'))) warnings.add('Missing or unknown StyleMap key.')
        break
      case 'LatLonAltBox':
        if (numeric(el, 'north', 90) <= numeric(el, 'south', -90)) warnings.add('Invalid region latitude bounds.')
        break
      case 'Lod': {
        const max = numeric(el, 'maxLodPixels', -1)
        if (max !== -1 && max <= numeric(el, 'minLodPixels')) warnings.add('Invalid region level of detail.')
        break
      }
      case 'ScreenOverlay':
        if (!child(el, 'screenXY')) warnings.add('Screen overlay has no screen position.')
        if (!value(child(el, 'Icon'), 'href')) warnings.add('Screen overlay has no image.')
        break
    }
  }
}
