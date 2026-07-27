import test from "node:test";
import assert from "node:assert/strict";

import { calculateHistogram, calculateVectorscope } from "../src/scopes.js";

test("histogram counts every pixel in each channel", () => {
  const pixels = new Uint8ClampedArray([
    0, 0, 0, 255,
    255, 128, 64, 255,
  ]);
  const histogram = calculateHistogram(pixels);

  assert.equal(histogram.red.reduce((sum, value) => sum + value, 0), 2);
  assert.equal(histogram.green[128], 1);
  assert.equal(histogram.blue[64], 1);
  assert.equal(histogram.luma.reduce((sum, value) => sum + value, 0), 2);
});

test("vectorscope places neutral pixels at its center", () => {
  const samples = calculateVectorscope(
    new Uint8ClampedArray([128, 128, 128, 255]),
  );

  assert.ok(Math.abs(samples[0].x - 0.5) < 0.01);
  assert.ok(Math.abs(samples[0].y - 0.5) < 0.01);
});
