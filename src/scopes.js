const clampByte = (value) => Math.max(0, Math.min(255, Math.round(value)));

export function calculateHistogram(pixels) {
  const histogram = {
    red: new Uint32Array(256),
    green: new Uint32Array(256),
    blue: new Uint32Array(256),
    luma: new Uint32Array(256),
  };
  for (let index = 0; index < pixels.length; index += 4) {
    const red = pixels[index];
    const green = pixels[index + 1];
    const blue = pixels[index + 2];
    histogram.red[red] += 1;
    histogram.green[green] += 1;
    histogram.blue[blue] += 1;
    histogram.luma[clampByte(red * 0.2126 + green * 0.7152 + blue * 0.0722)] += 1;
  }
  return histogram;
}

export function calculateVectorscope(pixels, stride = 1) {
  const samples = [];
  for (let index = 0; index < pixels.length; index += 4 * stride) {
    const red = pixels[index] / 255;
    const green = pixels[index + 1] / 255;
    const blue = pixels[index + 2] / 255;
    const cb = -0.1146 * red - 0.3854 * green + 0.5 * blue;
    const cr = 0.5 * red - 0.4542 * green - 0.0458 * blue;
    samples.push({ x: 0.5 + cb, y: 0.5 - cr });
  }
  return samples;
}

export function calculateWaveform(pixels, width, height, stride = 1) {
  const samples = [];
  for (let y = 0; y < height; y += stride) {
    for (let x = 0; x < width; x += stride) {
      const index = (y * width + x) * 4;
      const luma =
        (pixels[index] * 0.2126 +
          pixels[index + 1] * 0.7152 +
          pixels[index + 2] * 0.0722) /
        255;
      samples.push({ x: x / Math.max(1, width - 1), y: 1 - luma });
    }
  }
  return samples;
}
