import test from "node:test";
import assert from "node:assert/strict";

import { classifyMedia, supportedImageExportType } from "../src/media.js";

test("classifies supported stills, videos, LUTs, and presets", () => {
  assert.equal(classifyMedia({ name: "frame.png", type: "image/png" }), "image");
  assert.equal(classifyMedia({ name: "clip.MKV", type: "" }), "video");
  assert.equal(classifyMedia({ name: "look.cube", type: "" }), "lut");
  assert.equal(classifyMedia({ name: "grade.json", type: "application/json" }), "preset");
  assert.equal(classifyMedia({ name: "notes.txt", type: "text/plain" }), "unknown");
});

test("normalizes supported still export formats", () => {
  assert.equal(supportedImageExportType("png"), "image/png");
  assert.equal(supportedImageExportType("jpg"), "image/jpeg");
  assert.equal(supportedImageExportType("webp"), "image/webp");
  assert.equal(supportedImageExportType("tiff"), null);
});
