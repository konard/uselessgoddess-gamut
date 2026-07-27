const IDENTITY_CURVE = Object.freeze([
  Object.freeze({ x: 0, y: 0 }),
  Object.freeze({ x: 1, y: 1 }),
]);

const NODE_DEFINITIONS = Object.freeze([
  ["wheels", "Wheels"],
  ["curves", "Curves"],
  ["adjust", "Adjust"],
  ["split", "Split tone"],
  ["film", "Film"],
  ["lut", "LUT"],
]);
const NODE_TYPES = new Set(NODE_DEFINITIONS.map(([type]) => type));

const clone = (value) => structuredClone(value);

function wheel() {
  return { color: [0, 0, 0], master: 0 };
}

export function createDefaultProject() {
  return {
    version: 1,
    name: "Untitled grade",
    nodes: NODE_DEFINITIONS.map(([type, label]) => ({
      id: type,
      type,
      label,
      enabled: true,
      intensity: 1,
    })),
    wheels: {
      lift: wheel(),
      gamma: wheel(),
      gain: wheel(),
    },
    curves: {
      master: clone(IDENTITY_CURVE),
      red: clone(IDENTITY_CURVE),
      green: clone(IDENTITY_CURVE),
      blue: clone(IDENTITY_CURVE),
    },
    adjust: {
      exposure: 0,
      contrast: 1,
      saturation: 1,
      vibrance: 0,
      temperature: 0,
      tint: 0,
    },
    split: {
      shadows: { hue: 220, saturation: 0, amount: 0 },
      midtones: { hue: 35, saturation: 0, amount: 0 },
      highlights: { hue: 45, saturation: 0, amount: 0 },
    },
    film: {
      grain: 0,
      size: 0.5,
      vignette: 0,
      feather: 0.5,
      halation: 0,
    },
    lut: {
      name: "",
      intensity: 1,
      data: null,
    },
  };
}

function preset(name, mutate) {
  const project = createDefaultProject();
  project.name = name;
  mutate(project);
  return Object.freeze({ name, project });
}

export const BUILT_IN_PRESETS = Object.freeze([
  preset("Clean slate", () => {}),
  preset("Amber print", (project) => {
    project.adjust.contrast = 1.12;
    project.adjust.saturation = 0.92;
    project.adjust.temperature = 0.12;
    project.split.shadows = { hue: 205, saturation: 0.22, amount: 0.15 };
    project.split.highlights = { hue: 38, saturation: 0.3, amount: 0.22 };
    project.film.grain = 0.12;
    project.film.vignette = 0.14;
  }),
  preset("Silver dusk", (project) => {
    project.adjust.exposure = -0.12;
    project.adjust.contrast = 1.16;
    project.adjust.saturation = 0.72;
    project.adjust.temperature = -0.1;
    project.split.shadows = { hue: 218, saturation: 0.34, amount: 0.22 };
    project.split.highlights = { hue: 48, saturation: 0.16, amount: 0.08 };
    project.film.grain = 0.18;
    project.film.vignette = 0.2;
  }),
  preset("Soft bloom", (project) => {
    project.adjust.exposure = 0.15;
    project.adjust.contrast = 0.92;
    project.adjust.saturation = 0.88;
    project.wheels.lift.master = 0.035;
    project.film.halation = 0.3;
    project.film.grain = 0.08;
  }),
  preset("Neon noir", (project) => {
    project.adjust.contrast = 1.3;
    project.adjust.saturation = 1.18;
    project.split.shadows = { hue: 192, saturation: 0.65, amount: 0.32 };
    project.split.highlights = { hue: 326, saturation: 0.55, amount: 0.25 };
    project.film.vignette = 0.28;
    project.film.halation = 0.18;
  }),
]);

export function reorderNode(project, nodeId, direction) {
  const next = clone(project);
  const from = next.nodes.findIndex((node) => node.id === nodeId);
  const to = Math.max(0, Math.min(next.nodes.length - 1, from + direction));
  if (from < 0 || from === to) return next;
  const [node] = next.nodes.splice(from, 1);
  next.nodes.splice(to, 0, node);
  return next;
}

export function serializeProject(project) {
  return JSON.stringify(project, null, 2);
}

export function deserializeProject(serialized) {
  let parsed;
  try {
    parsed = typeof serialized === "string" ? JSON.parse(serialized) : clone(serialized);
  } catch {
    throw new Error("Preset is not valid JSON.");
  }
  if (parsed?.version !== 1) {
    throw new Error(`Unsupported preset version: ${parsed?.version ?? "missing"}.`);
  }
  if (!Array.isArray(parsed.nodes) || !parsed.adjust || !parsed.curves) {
    throw new Error("Preset is missing required grading data.");
  }
  const nodeTypes = parsed.nodes.map((node) => node?.type);
  if (
    parsed.nodes.length !== NODE_DEFINITIONS.length ||
    new Set(nodeTypes).size !== NODE_DEFINITIONS.length ||
    nodeTypes.some((type) => !NODE_TYPES.has(type)) ||
    parsed.nodes.some(
      (node) =>
        typeof node.enabled !== "boolean" ||
        !Number.isFinite(node.intensity) ||
        node.intensity < 0 ||
        node.intensity > 1,
    )
  ) {
    throw new Error("Preset contains an invalid node stack.");
  }
  return parsed;
}

export function resetSection(project, section) {
  const next = clone(project);
  const defaults = createDefaultProject();
  if (!(section in defaults)) return next;
  next[section] = clone(defaults[section]);
  return next;
}
