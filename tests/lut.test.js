import test from "node:test";
import assert from "node:assert/strict";

import {
  exportCube,
  parseCube,
  parseThreeDL,
  sampleLut,
} from "../src/lut.js";
import { createDefaultProject } from "../src/state.js";

test("parses a CUBE LUT and performs trilinear sampling", () => {
  const lut = parseCube(`
TITLE "Identity 2"
LUT_3D_SIZE 2
DOMAIN_MIN 0 0 0
DOMAIN_MAX 1 1 1
0 0 0
1 0 0
0 1 0
1 1 0
0 0 1
1 0 1
0 1 1
1 1 1
`);

  assert.equal(lut.size, 2);
  assert.deepEqual(sampleLut(lut, [0.25, 0.5, 0.75]), [0.25, 0.5, 0.75]);
});

test("parses a minimal 3DL LUT", () => {
  const lut = parseThreeDL(`
0 1023
0 0 0
1023 0 0
0 1023 0
1023 1023 0
0 0 1023
1023 0 1023
0 1023 1023
1023 1023 1023
`);

  assert.equal(lut.size, 2);
  assert.deepEqual(sampleLut(lut, [1, 1, 1]), [1, 1, 1]);
});

test("exports a complete baked CUBE with metadata", () => {
  const output = exportCube(createDefaultProject(), { size: 2, title: "Test" });
  const dataLines = output
    .split("\n")
    .filter((line) => /^\d+\.\d+ \d+\.\d+ \d+\.\d+$/.test(line));

  assert.match(output, /TITLE "Test"/);
  assert.match(output, /LUT_3D_SIZE 2/);
  assert.equal(dataLines.length, 8);
});
