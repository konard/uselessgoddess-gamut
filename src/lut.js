import { applyGradePixel, clamp } from "./color.js";

function cleanLines(input) {
  return input
    .split(/\r?\n/)
    .map((line) => line.replace(/#.*$/, "").trim())
    .filter(Boolean);
}

function numericValues(line) {
  const values = line.split(/\s+/).map(Number);
  return values.every(Number.isFinite) ? values : null;
}

export function parseCube(input) {
  const lines = cleanLines(input);
  let title = "Imported LUT";
  let size = 0;
  let domainMin = [0, 0, 0];
  let domainMax = [1, 1, 1];
  const data = [];

  for (const line of lines) {
    if (/^TITLE\s/i.test(line)) {
      title = line.replace(/^TITLE\s+/i, "").replace(/^"|"$/g, "");
    } else if (/^LUT_3D_SIZE\s/i.test(line)) {
      size = Number(line.split(/\s+/).at(-1));
    } else if (/^DOMAIN_MIN\s/i.test(line)) {
      domainMin = line.split(/\s+/).slice(1).map(Number);
    } else if (/^DOMAIN_MAX\s/i.test(line)) {
      domainMax = line.split(/\s+/).slice(1).map(Number);
    } else {
      const values = numericValues(line);
      if (values?.length === 3) {
        data.push(...values.map((value) => clamp(value)));
      }
    }
  }
  if (!Number.isInteger(size) || size < 2 || data.length !== size ** 3 * 3) {
    throw new Error("Invalid CUBE LUT: the declared grid does not match its samples.");
  }
  return { title, size, domainMin, domainMax, data };
}

export function parseThreeDL(input) {
  const lines = cleanLines(input);
  const rows = lines.map(numericValues).filter(Boolean);
  if (rows.length < 2) throw new Error("Invalid 3DL LUT: not enough data.");
  const grid = rows.shift();
  const dataRows = rows.filter((row) => row.length === 3);
  const size = Math.round(Math.cbrt(dataRows.length));
  if (size < 2 || size ** 3 !== dataRows.length) {
    throw new Error("Invalid 3DL LUT: samples do not form a cubic grid.");
  }
  let maximum = -Infinity;
  for (const value of grid) maximum = Math.max(maximum, value);
  for (const row of dataRows) {
    for (const value of row) maximum = Math.max(maximum, value);
  }
  if (!Number.isFinite(maximum) || maximum <= 0) {
    throw new Error("Invalid 3DL LUT: sample range is empty.");
  }
  return {
    title: "Imported 3DL",
    size,
    domainMin: [0, 0, 0],
    domainMax: [1, 1, 1],
    data: dataRows.flatMap((row) =>
      row.map((value) => clamp(value / maximum)),
    ),
  };
}

export function sampleLut(lut, color) {
  const project = {
    nodes: [{ id: "lut", type: "lut", enabled: true, intensity: 1 }],
    lut: { data: lut, intensity: 1 },
  };
  return applyGradePixel([...color, 1], project).slice(0, 3);
}

export function exportCube(project, { size = 17, title = "GAMUT grade" } = {}) {
  if (!Number.isInteger(size) || size < 2 || size > 65) {
    throw new Error("LUT grid size must be between 2 and 65.");
  }
  const safeTitle = title.replaceAll('"', "'");
  const lines = [
    `TITLE "${safeTitle}"`,
    `# Baked by GAMUT`,
    `LUT_3D_SIZE ${size}`,
    "DOMAIN_MIN 0.000000 0.000000 0.000000",
    "DOMAIN_MAX 1.000000 1.000000 1.000000",
  ];
  const divisor = size - 1;
  for (let blue = 0; blue < size; blue += 1) {
    for (let green = 0; green < size; green += 1) {
      for (let red = 0; red < size; red += 1) {
        const graded = applyGradePixel(
          [red / divisor, green / divisor, blue / divisor, 1],
          project,
        );
        lines.push(graded.slice(0, 3).map((value) => value.toFixed(6)).join(" "));
      }
    }
  }
  return `${lines.join("\n")}\n`;
}
