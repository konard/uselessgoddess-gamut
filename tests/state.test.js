import test from "node:test";
import assert from "node:assert/strict";

import {
  BUILT_IN_PRESETS,
  createDefaultProject,
  deserializeProject,
  reorderNode,
  serializeProject,
} from "../src/state.js";

test("the default project exposes the complete non-destructive stack", () => {
  const project = createDefaultProject();
  assert.deepEqual(project.nodes.map((node) => node.type), [
    "wheels",
    "curves",
    "adjust",
    "split",
    "film",
    "lut",
  ]);
  assert.ok(project.nodes.every((node) => node.enabled && node.intensity === 1));
});

test("node reordering is immutable", () => {
  const project = createDefaultProject();
  const reordered = reorderNode(project, "film", -1);

  assert.equal(project.nodes[4].type, "film");
  assert.equal(reordered.nodes[3].type, "film");
  assert.equal(reordered.nodes[4].type, "split");
});

test("projects serialize with a version and reject malformed presets", () => {
  const project = createDefaultProject();
  const restored = deserializeProject(serializeProject(project));
  assert.equal(restored.version, 1);
  assert.deepEqual(restored.nodes, project.nodes);

  assert.throws(() => deserializeProject('{"version":99}'), /Unsupported/);
  assert.throws(
    () =>
      deserializeProject(
        JSON.stringify({
          ...project,
          nodes: [{ type: "script", enabled: true, intensity: 1 }],
        }),
      ),
    /invalid node stack/,
  );
});

test("built-in presets are named project snapshots", () => {
  assert.ok(BUILT_IN_PRESETS.length >= 4);
  for (const preset of BUILT_IN_PRESETS) {
    assert.ok(preset.name);
    assert.equal(preset.project.version, 1);
  }
});
