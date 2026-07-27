# GAMUT

GAMUT is a private, fully client-side color grading studio for stills and video.
It uses WebGPU compute shaders when available and keeps a compatible Canvas
renderer for browsers without WebGPU. Media never leaves the tab.

![GAMUT desktop studio](docs/screenshots/gamut-desktop.png)

## What works

- Lift, gamma, and gain wheels with master controls
- RGB master and per-channel curves
- Exposure, contrast, saturation, vibrance, temperature, and tint
- Three-way split toning, grain, vignette, and halation
- Reorderable, bypassable nodes with per-node intensity
- Waveform, RGB parade, vectorscope, and histogram
- Split comparison and hold-to-bypass (`\`)
- Undo/redo and five built-in looks
- CUBE and 3DL import with intensity control
- A baked 33³ CUBE export and editable JSON presets
- PNG, JPEG, and WebP still export
- Local MP4/WebM video preview and WebCodecs H.264/MP4 export
- Best-effort MKV/OBS preview when the browser provides the container and codecs

## Video boundary in v1

Video export is deliberately browser-native: frames are encoded with WebCodecs
and muxed with `mp4-muxer`; there is no `ffmpeg.wasm` and no cross-origin
isolation requirement. Audio plays during preview but is not carried into v1
exports. WebCodecs does not demux containers itself, so input support follows
the browser's native media stack. An unsupported MKV receives a clear local
error and is never uploaded.

## Develop

Requires Node.js 20.19 or newer.

```sh
npm install
npm run dev
```

Run all automated checks and create the Pages-ready static build:

```sh
npm run check
```

The test suite covers color transforms, node intensity/order, undo/redo,
project serialization, media classification, scopes, CUBE/3DL parsing,
trilinear LUT sampling, and baked LUT output.

## Deploy

The included GitHub Actions workflow verifies every pull request. Pushes to
`main` are built with relative asset paths and deployed through the repository's
GitHub Pages Actions source.
