// Geometry only: ez-tree loads its bundled textures as it is imported, and Node has no DOM. None of
// its textures is read; this stand-in only lets the import finish.
globalThis.document = {
  createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, style: {}, set src(_) {} }),
}
