import test from "node:test";
import assert from "node:assert/strict";

import { ProjectHistory } from "../src/history.js";
import { createDefaultProject } from "../src/state.js";

test("history restores committed states and supports redo", () => {
  const initial = createDefaultProject();
  const history = new ProjectHistory(initial);
  const edited = structuredClone(initial);
  edited.adjust.exposure = 1.5;

  history.commit(edited);
  assert.equal(history.undo().adjust.exposure, 0);
  assert.equal(history.redo().adjust.exposure, 1.5);
});

test("a new commit clears the redo branch", () => {
  const initial = createDefaultProject();
  const history = new ProjectHistory(initial);
  const first = structuredClone(initial);
  first.adjust.contrast = 1.2;
  history.commit(first);
  history.undo();

  const replacement = structuredClone(initial);
  replacement.adjust.saturation = 0.5;
  history.commit(replacement);

  assert.equal(history.canRedo, false);
});
