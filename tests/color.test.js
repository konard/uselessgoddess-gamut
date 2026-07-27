import test from "node:test";
import assert from "node:assert/strict";

import {
  applyGradePixel,
  interpolateCurve,
  rgbToHsv,
  hsvToRgb,
} from "../src/color.js";
import { createDefaultProject } from "../src/state.js";

test("interpolateCurve keeps an identity curve linear", () => {
  const identity = [
    { x: 0, y: 0 },
    { x: 1, y: 1 },
  ];

  assert.equal(interpolateCurve(identity, 0.25), 0.25);
  assert.equal(interpolateCurve(identity, 0.75), 0.75);
});

test("disabled adjustment nodes do not alter pixels", () => {
  const project = createDefaultProject();
  project.adjust.exposure = 2;
  project.nodes.find((node) => node.type === "adjust").enabled = false;

  assert.deepEqual(applyGradePixel([0.25, 0.4, 0.7, 1], project), [
    0.25, 0.4, 0.7, 1,
  ]);
});

test("node intensity blends a correction with its input", () => {
  const project = createDefaultProject();
  project.adjust.exposure = 1;
  project.nodes.find((node) => node.type === "adjust").intensity = 0.5;

  const graded = applyGradePixel([0.25, 0.25, 0.25, 1], project);
  assert.ok(Math.abs(graded[0] - 0.375) < 0.0001);
  assert.ok(Math.abs(graded[1] - 0.375) < 0.0001);
  assert.ok(Math.abs(graded[2] - 0.375) < 0.0001);
});

test("HSV conversion round-trips representative colors", () => {
  for (const rgb of [
    [1, 0, 0],
    [0.2, 0.8, 0.4],
    [0.5, 0.5, 0.5],
  ]) {
    const roundTrip = hsvToRgb(rgbToHsv(rgb));
    roundTrip.forEach((channel, index) => {
      assert.ok(Math.abs(channel - rgb[index]) < 0.0001);
    });
  }
});
