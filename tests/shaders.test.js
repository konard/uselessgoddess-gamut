import test from "node:test";
import assert from "node:assert/strict";

import { WgslReflect } from "wgsl_reflect/wgsl_reflect.module.js";

import { COMPUTE_SHADER, DISPLAY_SHADER } from "../src/renderer.js";

test("compute shader parses with the expected entry point and bindings", () => {
  const reflection = new WgslReflect(COMPUTE_SHADER);
  const bindings = reflection.getBindGroups()[0].filter(Boolean);

  assert.deepEqual(reflection.entry.compute.map((entry) => entry.name), ["main"]);
  assert.equal(bindings.length, 7);
  assert.equal(reflection.findResource(0, 3).name, "settings");
  assert.equal(reflection.findResource(0, 4).name, "curves");
});

test("display shader parses with its vertex and fragment entry points", () => {
  const reflection = new WgslReflect(DISPLAY_SHADER);

  assert.deepEqual(reflection.entry.vertex.map((entry) => entry.name), [
    "vertexMain",
  ]);
  assert.deepEqual(reflection.entry.fragment.map((entry) => entry.name), [
    "fragmentMain",
  ]);
  assert.equal(reflection.getBindGroups()[0].filter(Boolean).length, 4);
});
