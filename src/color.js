const clamp = (value, minimum = 0, maximum = 1) =>
  Math.min(maximum, Math.max(minimum, value));

const mix = (from, to, amount) => from + (to - from) * amount;

export function interpolateCurve(points, input) {
  const x = clamp(input);
  const sorted = [...points].sort((a, b) => a.x - b.x);
  if (x <= sorted[0].x) return sorted[0].y;
  if (x >= sorted.at(-1).x) return sorted.at(-1).y;
  const upperIndex = sorted.findIndex((point) => point.x >= x);
  const lower = sorted[upperIndex - 1];
  const upper = sorted[upperIndex];
  const range = upper.x - lower.x || 1;
  return clamp(mix(lower.y, upper.y, (x - lower.x) / range));
}

export function rgbToHsv([red, green, blue]) {
  const maximum = Math.max(red, green, blue);
  const minimum = Math.min(red, green, blue);
  const delta = maximum - minimum;
  let hue = 0;
  if (delta) {
    if (maximum === red) hue = ((green - blue) / delta) % 6;
    else if (maximum === green) hue = (blue - red) / delta + 2;
    else hue = (red - green) / delta + 4;
    hue = ((hue * 60) + 360) % 360;
  }
  return [hue, maximum === 0 ? 0 : delta / maximum, maximum];
}

export function hsvToRgb([hue, saturation, value]) {
  const chroma = value * saturation;
  const section = (((hue % 360) + 360) % 360) / 60;
  const x = chroma * (1 - Math.abs((section % 2) - 1));
  let prime;
  if (section < 1) prime = [chroma, x, 0];
  else if (section < 2) prime = [x, chroma, 0];
  else if (section < 3) prime = [0, chroma, x];
  else if (section < 4) prime = [0, x, chroma];
  else if (section < 5) prime = [x, 0, chroma];
  else prime = [chroma, 0, x];
  const match = value - chroma;
  return prime.map((channel) => channel + match);
}

function blendColor(input, output, intensity) {
  return input.map((channel, index) =>
    index === 3 ? channel : mix(channel, output[index], intensity),
  );
}

function applyWheels(color, wheels) {
  let result = color.slice(0, 3);
  const lift = wheels.lift;
  const gamma = wheels.gamma;
  const gain = wheels.gain;
  result = result.map((channel, index) =>
    clamp(channel + lift.master + lift.color[index] * 0.18),
  );
  result = result.map((channel, index) => {
    const gammaValue = Math.max(0.1, 1 - gamma.master - gamma.color[index] * 0.5);
    return clamp(channel ** gammaValue);
  });
  result = result.map((channel, index) =>
    clamp(channel * (1 + gain.master + gain.color[index] * 0.4)),
  );
  return [...result, color[3]];
}

function applyCurves(color, curves) {
  const master = color.slice(0, 3).map((channel) =>
    interpolateCurve(curves.master, channel),
  );
  return [
    interpolateCurve(curves.red, master[0]),
    interpolateCurve(curves.green, master[1]),
    interpolateCurve(curves.blue, master[2]),
    color[3],
  ];
}

function applyAdjust(color, adjust) {
  let result = color.slice(0, 3).map((channel) => channel * 2 ** adjust.exposure);
  const temperature = adjust.temperature;
  const tint = adjust.tint;
  result[0] *= 1 + temperature * 0.24 + tint * 0.06;
  result[1] *= 1 - Math.abs(temperature) * 0.04 - tint * 0.1;
  result[2] *= 1 - temperature * 0.24 + tint * 0.06;
  result = result.map((channel) =>
    (channel - 0.5) * adjust.contrast + 0.5,
  );
  const luma = result[0] * 0.2126 + result[1] * 0.7152 + result[2] * 0.0722;
  const currentSaturation = Math.max(...result) - Math.min(...result);
  const vibrance =
    adjust.vibrance >= 0
      ? adjust.vibrance * (1 - clamp(currentSaturation))
      : adjust.vibrance;
  const saturation = Math.max(0, adjust.saturation + vibrance);
  return [
    clamp(mix(luma, result[0], saturation)),
    clamp(mix(luma, result[1], saturation)),
    clamp(mix(luma, result[2], saturation)),
    color[3],
  ];
}

function toneColor(tone) {
  return hsvToRgb([tone.hue, clamp(tone.saturation), 1]);
}

function applySplit(color, split) {
  const luma = color[0] * 0.2126 + color[1] * 0.7152 + color[2] * 0.0722;
  const weights = [
    clamp(1 - luma * 2),
    clamp(1 - Math.abs(luma - 0.5) * 2),
    clamp(luma * 2 - 1),
  ];
  const tones = [split.shadows, split.midtones, split.highlights];
  const result = color.slice(0, 3);
  tones.forEach((tone, toneIndex) => {
    const amount = clamp(tone.amount) * weights[toneIndex];
    const tint = toneColor(tone);
    result.forEach((channel, index) => {
      result[index] = mix(channel, channel * tint[index] * 1.35, amount);
    });
  });
  return [...result.map((channel) => clamp(channel)), color[3]];
}

function hashNoise(x, y, seed) {
  const value = Math.sin(x * 12.9898 + y * 78.233 + seed * 37.719) * 43758.5453;
  return value - Math.floor(value);
}

function applyFilm(color, film, context) {
  const { x = 0.5, y = 0.5, time = 0 } = context;
  let result = color.slice(0, 3);
  if (film.grain) {
    const scale = 2 + (1 - film.size) * 8;
    const noise = (hashNoise(x * scale, y * scale, time) - 0.5) * film.grain * 0.2;
    result = result.map((channel) => channel + noise);
  }
  if (film.vignette) {
    const distance = Math.hypot(x - 0.5, y - 0.5) / 0.707;
    const start = 0.25 + film.feather * 0.35;
    const vignette = clamp((distance - start) / Math.max(0.05, 1 - start));
    result = result.map((channel) => channel * (1 - vignette * film.vignette));
  }
  if (film.halation) {
    const luma = result[0] * 0.2126 + result[1] * 0.7152 + result[2] * 0.0722;
    const glow = clamp((luma - 0.62) / 0.38) * film.halation;
    result[0] += glow * 0.12;
    result[1] += glow * 0.035;
  }
  return [...result.map((channel) => clamp(channel)), color[3]];
}

function lutAt(lut, red, green, blue) {
  const offset = ((blue * lut.size + green) * lut.size + red) * 3;
  return lut.data.slice(offset, offset + 3);
}

function applyLut(color, lutState) {
  const lut = lutState.data;
  if (!lut?.size || !lut.data) return color;
  const domainMin = lut.domainMin ?? [0, 0, 0];
  const domainMax = lut.domainMax ?? [1, 1, 1];
  const scaled = color.slice(0, 3).map((channel, index) =>
    clamp((channel - domainMin[index]) / (domainMax[index] - domainMin[index] || 1)) *
      (lut.size - 1),
  );
  const low = scaled.map(Math.floor);
  const high = scaled.map((value) => Math.min(lut.size - 1, Math.ceil(value)));
  const fraction = scaled.map((value, index) => value - low[index]);
  const corners = [];
  for (const blue of [low[2], high[2]]) {
    for (const green of [low[1], high[1]]) {
      for (const red of [low[0], high[0]]) {
        corners.push(lutAt(lut, red, green, blue));
      }
    }
  }
  const interpolate = (a, b, amount) =>
    a.map((channel, index) => mix(channel, b[index], amount));
  const x00 = interpolate(corners[0], corners[1], fraction[0]);
  const x10 = interpolate(corners[2], corners[3], fraction[0]);
  const x01 = interpolate(corners[4], corners[5], fraction[0]);
  const x11 = interpolate(corners[6], corners[7], fraction[0]);
  const y0 = interpolate(x00, x10, fraction[1]);
  const y1 = interpolate(x01, x11, fraction[1]);
  const sampled = interpolate(y0, y1, fraction[2]);
  return [
    ...color.slice(0, 3).map((channel, index) =>
      mix(channel, sampled[index], lutState.intensity),
    ),
    color[3],
  ];
}

export function applyGradePixel(pixel, project, context = {}) {
  let color = pixel.slice();
  for (const node of project.nodes) {
    if (!node.enabled || node.intensity <= 0) continue;
    let output = color;
    if (node.type === "wheels") output = applyWheels(color, project.wheels);
    else if (node.type === "curves") output = applyCurves(color, project.curves);
    else if (node.type === "adjust") output = applyAdjust(color, project.adjust);
    else if (node.type === "split") output = applySplit(color, project.split);
    else if (node.type === "film") output = applyFilm(color, project.film, context);
    else if (node.type === "lut") output = applyLut(color, project.lut);
    color = blendColor(color, output, clamp(node.intensity));
  }
  return [...color.slice(0, 3).map((channel) => clamp(channel)), color[3]];
}

export { clamp };
