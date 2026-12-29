# LERC

`lercEncode.ts` writes LERC2 (version 3) blobs, the format of Esri's Limited Error Raster
Compression ([github.com/Esri/lerc](https://github.com/Esri/lerc), Apache-2.0, Copyright 2015 Esri).
The encoder is PGMaps' own, written from how Esri's JavaScript decoder (`node_modules/lerc`, which
geotiff.js uses and PGMaps reads with) reads a blob: header, Fletcher-32 checksum, run-length mask,
8 × 8 micro blocks, offset type reduction and bit stuffing. No Esri code is copied. The decoder itself
is used unchanged as a dependency under its Apache-2.0 licence.
