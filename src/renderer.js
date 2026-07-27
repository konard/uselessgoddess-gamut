import { applyGradePixel, hsvToRgb, interpolateCurve } from "./color.js";

const NODE_CODES = {
  wheels: 1,
  curves: 2,
  adjust: 3,
  split: 4,
  film: 5,
  lut: 6,
};

export const COMPUTE_SHADER = /* wgsl */ `
struct Settings {
  values: array<vec4f, 16>,
}

@group(0) @binding(0) var sourceTexture: texture_2d<f32>;
@group(0) @binding(1) var sourceSampler: sampler;
@group(0) @binding(2) var outputTexture: texture_storage_2d<rgba8unorm, write>;
@group(0) @binding(3) var<uniform> settings: Settings;
@group(0) @binding(4) var<storage, read> curves: array<f32>;
@group(0) @binding(5) var lutTexture: texture_3d<f32>;
@group(0) @binding(6) var lutSampler: sampler;

fn luminance(color: vec3f) -> f32 {
  return dot(color, vec3f(0.2126, 0.7152, 0.0722));
}

fn curve(channel: u32, value: f32) -> f32 {
  let index = u32(round(clamp(value, 0.0, 1.0) * 255.0));
  return curves[channel * 256u + index];
}

fn applyWheels(input: vec3f) -> vec3f {
  let lift = settings.values[3];
  let gamma = settings.values[4];
  let gain = settings.values[5];
  var color = clamp(input + vec3f(lift.w) + lift.rgb * 0.18, vec3f(0.0), vec3f(1.0));
  let gammaValue = max(vec3f(0.1), vec3f(1.0 - gamma.w) - gamma.rgb * 0.5);
  color = pow(color, gammaValue);
  return clamp(color * (vec3f(1.0 + gain.w) + gain.rgb * 0.4), vec3f(0.0), vec3f(1.0));
}

fn applyCurves(input: vec3f) -> vec3f {
  let master = vec3f(curve(0u, input.r), curve(0u, input.g), curve(0u, input.b));
  return vec3f(curve(1u, master.r), curve(2u, master.g), curve(3u, master.b));
}

fn applyAdjust(input: vec3f) -> vec3f {
  let adjust = settings.values[0];
  let cast = settings.values[1];
  var color = input * exp2(adjust.x);
  color *= vec3f(
    1.0 + cast.x * 0.24 + cast.y * 0.06,
    1.0 - abs(cast.x) * 0.04 - cast.y * 0.1,
    1.0 - cast.x * 0.24 + cast.y * 0.06
  );
  color = (color - vec3f(0.5)) * adjust.y + vec3f(0.5);
  let luma = luminance(color);
  let chroma = max(color.r, max(color.g, color.b)) - min(color.r, min(color.g, color.b));
  var vibrance = adjust.w;
  if (vibrance >= 0.0) {
    vibrance *= 1.0 - clamp(chroma, 0.0, 1.0);
  }
  let saturation = max(0.0, adjust.z + vibrance);
  return clamp(mix(vec3f(luma), color, saturation), vec3f(0.0), vec3f(1.0));
}

fn applySplit(input: vec3f) -> vec3f {
  let luma = luminance(input);
  let shadow = settings.values[6];
  let midtone = settings.values[7];
  let highlight = settings.values[8];
  let shadowWeight = clamp(1.0 - luma * 2.0, 0.0, 1.0) * shadow.w;
  let midWeight = clamp(1.0 - abs(luma - 0.5) * 2.0, 0.0, 1.0) * midtone.w;
  let highWeight = clamp(luma * 2.0 - 1.0, 0.0, 1.0) * highlight.w;
  var color = mix(input, input * shadow.rgb * 1.35, shadowWeight);
  color = mix(color, color * midtone.rgb * 1.35, midWeight);
  color = mix(color, color * highlight.rgb * 1.35, highWeight);
  return clamp(color, vec3f(0.0), vec3f(1.0));
}

fn noise(position: vec2f, seed: f32) -> f32 {
  return fract(sin(dot(position, vec2f(12.9898, 78.233)) + seed * 37.719) * 43758.5453);
}

fn applyFilm(input: vec3f, uv: vec2f) -> vec3f {
  let film = settings.values[1];
  let extras = settings.values[2];
  let detail = settings.values[12];
  var color = input;
  let grainScale = 2.0 + (1.0 - detail.x) * 8.0;
  let grain = (noise(uv * grainScale * 100.0, extras.y) - 0.5) * film.z * 0.2;
  color += vec3f(grain);
  let distance = length(uv - vec2f(0.5)) / 0.707;
  let start = 0.25 + detail.y * 0.35;
  let vignette = clamp((distance - start) / max(0.05, 1.0 - start), 0.0, 1.0);
  color *= 1.0 - vignette * film.w;
  let glow = clamp((luminance(color) - 0.62) / 0.38, 0.0, 1.0) * extras.x;
  color += vec3f(glow * 0.12, glow * 0.035, 0.0);
  return clamp(color, vec3f(0.0), vec3f(1.0));
}

fn applyLut(input: vec3f) -> vec3f {
  let sampled = textureSampleLevel(lutTexture, lutSampler, clamp(input, vec3f(0.0), vec3f(1.0)), 0.0).rgb;
  return mix(input, sampled, settings.values[2].z);
}

fn nodeData(index: u32) -> vec2f {
  let pair = settings.values[9u + index / 2u];
  if (index % 2u == 0u) {
    return pair.xy;
  }
  return pair.zw;
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let size = textureDimensions(sourceTexture);
  if (id.x >= size.x || id.y >= size.y) {
    return;
  }
  let position = vec2i(id.xy);
  let uv = (vec2f(id.xy) + vec2f(0.5)) / vec2f(size);
  var color = textureLoad(sourceTexture, position, 0).rgb;

  for (var index = 0u; index < 6u; index += 1u) {
    let node = nodeData(index);
    let code = u32(round(node.x));
    let amount = clamp(node.y, 0.0, 1.0);
    if (amount <= 0.0) {
      continue;
    }
    var corrected = color;
    if (code == 1u) {
      corrected = applyWheels(color);
    } else if (code == 2u) {
      corrected = applyCurves(color);
    } else if (code == 3u) {
      corrected = applyAdjust(color);
    } else if (code == 4u) {
      corrected = applySplit(color);
    } else if (code == 5u) {
      corrected = applyFilm(color, uv);
    } else if (code == 6u) {
      corrected = applyLut(color);
    }
    color = mix(color, corrected, amount);
  }
  textureStore(outputTexture, position, vec4f(clamp(color, vec3f(0.0), vec3f(1.0)), 1.0));
}
`;

export const DISPLAY_SHADER = /* wgsl */ `
struct Settings {
  values: array<vec4f, 16>,
}

@group(0) @binding(0) var sourceTexture: texture_2d<f32>;
@group(0) @binding(1) var gradedTexture: texture_2d<f32>;
@group(0) @binding(2) var displaySampler: sampler;
@group(0) @binding(3) var<uniform> settings: Settings;

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
}

@vertex
fn vertexMain(@builtin(vertex_index) index: u32) -> VertexOutput {
  let positions = array<vec2f, 3>(
    vec2f(-1.0, -1.0),
    vec2f(3.0, -1.0),
    vec2f(-1.0, 3.0)
  );
  let position = positions[index];
  var output: VertexOutput;
  output.position = vec4f(position, 0.0, 1.0);
  output.uv = vec2f(position.x * 0.5 + 0.5, 1.0 - (position.y * 0.5 + 0.5));
  return output;
}

@fragment
fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
  let source = textureSample(sourceTexture, displaySampler, input.uv);
  let graded = textureSample(gradedTexture, displaySampler, input.uv);
  let view = settings.values[13];
  if (view.z > 0.5 || (view.x > 0.5 && input.uv.x < view.y)) {
    return source;
  }
  return graded;
}
`;

function createIdentityLut(size = 2) {
  const data = new Uint8Array(size ** 3 * 4);
  let offset = 0;
  for (let blue = 0; blue < size; blue += 1) {
    for (let green = 0; green < size; green += 1) {
      for (let red = 0; red < size; red += 1) {
        data[offset] = Math.round((red / (size - 1)) * 255);
        data[offset + 1] = Math.round((green / (size - 1)) * 255);
        data[offset + 2] = Math.round((blue / (size - 1)) * 255);
        data[offset + 3] = 255;
        offset += 4;
      }
    }
  }
  return { size, data };
}

function createCurveTable(project) {
  const table = new Float32Array(4 * 256);
  const channels = ["master", "red", "green", "blue"];
  channels.forEach((channel, channelIndex) => {
    for (let index = 0; index < 256; index += 1) {
      table[channelIndex * 256 + index] = interpolateCurve(
        project.curves[channel],
        index / 255,
      );
    }
  });
  return table;
}

function packSettings(project, options) {
  const packed = new Float32Array(64);
  const write = (index, values) => packed.set(values, index * 4);
  const tone = (value) => [
    ...hsvToRgb([value.hue, value.saturation, 1]),
    value.amount,
  ];
  write(0, [
    project.adjust.exposure,
    project.adjust.contrast,
    project.adjust.saturation,
    project.adjust.vibrance,
  ]);
  write(1, [
    project.adjust.temperature,
    project.adjust.tint,
    project.film.grain,
    project.film.vignette,
  ]);
  write(2, [
    project.film.halation,
    options.time ?? performance.now() / 1000,
    project.lut.intensity,
    0,
  ]);
  for (const [index, wheelName] of ["lift", "gamma", "gain"].entries()) {
    const wheel = project.wheels[wheelName];
    write(index + 3, [...wheel.color, wheel.master]);
  }
  write(6, tone(project.split.shadows));
  write(7, tone(project.split.midtones));
  write(8, tone(project.split.highlights));
  for (let index = 0; index < 3; index += 1) {
    const first = project.nodes[index * 2];
    const second = project.nodes[index * 2 + 1];
    write(index + 9, [
      NODE_CODES[first.type],
      first.enabled ? first.intensity : 0,
      NODE_CODES[second.type],
      second.enabled ? second.intensity : 0,
    ]);
  }
  write(12, [project.film.size, project.film.feather, 0, 0]);
  write(13, [
    options.split ? 1 : 0,
    options.splitPosition ?? 0.5,
    options.bypass ? 1 : 0,
    0,
  ]);
  return packed;
}

function normalizeLut(lut) {
  if (!lut?.size || !lut?.data) return createIdentityLut();
  const data = new Uint8Array(lut.size ** 3 * 4);
  for (let input = 0, output = 0; input < lut.data.length; input += 3, output += 4) {
    data[output] = Math.round(lut.data[input] * 255);
    data[output + 1] = Math.round(lut.data[input + 1] * 255);
    data[output + 2] = Math.round(lut.data[input + 2] * 255);
    data[output + 3] = 255;
  }
  return { size: lut.size, data };
}

function fitDimensions(width, height, maximum) {
  const scale = Math.min(1, maximum / Math.max(width, height));
  return {
    width: Math.max(2, Math.round(width * scale)),
    height: Math.max(2, Math.round(height * scale)),
  };
}

function cpuProjectSignature(project) {
  return JSON.stringify({
    nodes: project.nodes,
    wheels: project.wheels,
    curves: project.curves,
    adjust: project.adjust,
    split: project.split,
    film: { halation: project.film.halation },
    lut: {
      name: project.lut.name,
      intensity: project.lut.intensity,
      size: project.lut.data?.size ?? 0,
    },
  });
}

function bakeCpuLut(project, size = 17) {
  const bakeProject = structuredClone(project);
  bakeProject.film.grain = 0;
  bakeProject.film.vignette = 0;
  const data = new Float32Array(size ** 3 * 3);
  const divisor = size - 1;
  let offset = 0;
  for (let blue = 0; blue < size; blue += 1) {
    for (let green = 0; green < size; green += 1) {
      for (let red = 0; red < size; red += 1) {
        const graded = applyGradePixel(
          [red / divisor, green / divisor, blue / divisor, 1],
          bakeProject,
          { x: 0.5, y: 0.5, time: 0 },
        );
        data[offset] = graded[0];
        data[offset + 1] = graded[1];
        data[offset + 2] = graded[2];
        offset += 3;
      }
    }
  }
  return { size, data };
}

function cpuLutChannel(lut, red, green, blue, channel) {
  return lut.data[((blue * lut.size + green) * lut.size + red) * 3 + channel];
}

function hashNoise(x, y, seed) {
  const value = Math.sin(x * 12.9898 + y * 78.233 + seed * 37.719) * 43758.5453;
  return value - Math.floor(value);
}

export class GradingRenderer {
  constructor(canvas, analysisCanvas) {
    this.canvas = canvas;
    this.analysisCanvas = analysisCanvas;
    this.analysisContext = analysisCanvas.getContext("2d", {
      willReadFrequently: true,
    });
    this.source = null;
    this.sourceWidth = 0;
    this.sourceHeight = 0;
    this.mode = "canvas";
    this.lastProject = null;
    this.lastOptions = {};
    this.analysisImageData = null;
    this.lutSignature = "";
  }

  async initialize() {
    if (!navigator.gpu) {
      this.context2d = this.canvas.getContext("2d", { willReadFrequently: true });
      return "Canvas fallback";
    }
    try {
      this.adapter = await navigator.gpu.requestAdapter({
        powerPreference: "high-performance",
      });
      if (!this.adapter) throw new Error("No WebGPU adapter");
      this.device = await this.adapter.requestDevice();
      this.context = this.canvas.getContext("webgpu");
      this.format = navigator.gpu.getPreferredCanvasFormat();
      this.context.configure({
        device: this.device,
        format: this.format,
        alphaMode: "opaque",
      });
      this.settingsBuffer = this.device.createBuffer({
        size: 256,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      });
      this.curvesBuffer = this.device.createBuffer({
        size: 4 * 256 * 4,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
      this.sampler = this.device.createSampler({
        magFilter: "linear",
        minFilter: "linear",
      });
      this.lutSampler = this.device.createSampler({
        magFilter: "linear",
        minFilter: "linear",
      });
      const computeModule = this.device.createShaderModule({ code: COMPUTE_SHADER });
      this.computePipeline = this.device.createComputePipeline({
        layout: "auto",
        compute: { module: computeModule, entryPoint: "main" },
      });
      const displayModule = this.device.createShaderModule({ code: DISPLAY_SHADER });
      this.displayPipeline = this.device.createRenderPipeline({
        layout: "auto",
        vertex: { module: displayModule, entryPoint: "vertexMain" },
        fragment: {
          module: displayModule,
          entryPoint: "fragmentMain",
          targets: [{ format: this.format }],
        },
        primitive: { topology: "triangle-list" },
      });
      this.uploadLut(null);
      this.mode = "webgpu";
      this.device.lost.then(() => {
        this.mode = "canvas";
      });
      return `WebGPU · ${this.adapter.info?.architecture || "compute"}`;
    } catch (error) {
      console.warn("WebGPU initialization failed, using Canvas 2D.", error);
      this.context2d = this.canvas.getContext("2d", { willReadFrequently: true });
      this.mode = "canvas";
      return "Canvas fallback";
    }
  }

  setSource(source, width, height) {
    this.source = source;
    this.sourceWidth = width;
    this.sourceHeight = height;
    const maximum =
      this.mode === "webgpu"
        ? Math.min(4096, this.device.limits.maxTextureDimension2D)
        : 720;
    const dimensions = fitDimensions(width, height, maximum);
    this.canvas.width = dimensions.width;
    this.canvas.height = dimensions.height;
    const analysis = fitDimensions(width, height, 240);
    this.analysisCanvas.width = analysis.width;
    this.analysisCanvas.height = analysis.height;
    this.uploadCanvas = document.createElement("canvas");
    this.uploadCanvas.width = dimensions.width;
    this.uploadCanvas.height = dimensions.height;
    this.uploadContext = this.uploadCanvas.getContext("2d");
    if (this.mode === "webgpu") {
      this.createFrameTextures();
    } else {
      this.sourceCanvas = document.createElement("canvas");
      this.sourceCanvas.width = dimensions.width;
      this.sourceCanvas.height = dimensions.height;
      this.sourceContext = this.sourceCanvas.getContext("2d", {
        willReadFrequently: true,
      });
    }
  }

  createFrameTextures() {
    this.sourceTexture?.destroy();
    this.outputTexture?.destroy();
    const size = {
      width: this.canvas.width,
      height: this.canvas.height,
    };
    this.sourceTexture = this.device.createTexture({
      size,
      format: "rgba8unorm",
      usage:
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.COPY_DST |
        GPUTextureUsage.COPY_SRC,
    });
    this.outputTexture = this.device.createTexture({
      size,
      format: "rgba8unorm",
      usage:
        GPUTextureUsage.STORAGE_BINDING |
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.COPY_SRC,
    });
  }

  uploadLut(lut) {
    this.lutTexture?.destroy();
    const normalized = normalizeLut(lut);
    this.lutTexture = this.device.createTexture({
      dimension: "3d",
      size: {
        width: normalized.size,
        height: normalized.size,
        depthOrArrayLayers: normalized.size,
      },
      format: "rgba8unorm",
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    this.device.queue.writeTexture(
      { texture: this.lutTexture },
      normalized.data,
      { bytesPerRow: normalized.size * 4, rowsPerImage: normalized.size },
      {
        width: normalized.size,
        height: normalized.size,
        depthOrArrayLayers: normalized.size,
      },
    );
  }

  render(project, options = {}) {
    if (!this.source) return;
    this.lastProject = project;
    this.lastOptions = options;
    if (this.mode === "webgpu") this.renderWebGpu(project, options);
    else this.renderCanvas(project, options);
    this.renderAnalysis(project, options);
  }

  renderWebGpu(project, options) {
    try {
      this.uploadContext.drawImage(
        this.source,
        0,
        0,
        this.canvas.width,
        this.canvas.height,
      );
      this.device.queue.copyExternalImageToTexture(
        { source: this.uploadCanvas },
        { texture: this.sourceTexture },
        { width: this.canvas.width, height: this.canvas.height },
      );
    } catch (error) {
      if (this.source instanceof HTMLVideoElement && this.source.readyState < 2) return;
      throw error;
    }
    const lut = project.lut.data;
    const signature = `${project.lut.name}:${lut?.size ?? 0}:${lut?.data?.length ?? 0}`;
    if (signature !== this.lutSignature) {
      this.uploadLut(lut);
      this.lutSignature = signature;
    }
    this.device.queue.writeBuffer(
      this.settingsBuffer,
      0,
      packSettings(project, options),
    );
    this.device.queue.writeBuffer(
      this.curvesBuffer,
      0,
      createCurveTable(project),
    );
    const computeBindGroup = this.device.createBindGroup({
      layout: this.computePipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: this.sourceTexture.createView() },
        { binding: 1, resource: this.sampler },
        { binding: 2, resource: this.outputTexture.createView() },
        { binding: 3, resource: { buffer: this.settingsBuffer } },
        { binding: 4, resource: { buffer: this.curvesBuffer } },
        { binding: 5, resource: this.lutTexture.createView() },
        { binding: 6, resource: this.lutSampler },
      ],
    });
    const displayBindGroup = this.device.createBindGroup({
      layout: this.displayPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: this.sourceTexture.createView() },
        { binding: 1, resource: this.outputTexture.createView() },
        { binding: 2, resource: this.sampler },
        { binding: 3, resource: { buffer: this.settingsBuffer } },
      ],
    });
    const encoder = this.device.createCommandEncoder();
    const compute = encoder.beginComputePass();
    compute.setPipeline(this.computePipeline);
    compute.setBindGroup(0, computeBindGroup);
    compute.dispatchWorkgroups(
      Math.ceil(this.canvas.width / 8),
      Math.ceil(this.canvas.height / 8),
    );
    compute.end();
    const render = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: this.context.getCurrentTexture().createView(),
          loadOp: "clear",
          storeOp: "store",
          clearValue: { r: 0.03, g: 0.03, b: 0.025, a: 1 },
        },
      ],
    });
    render.setPipeline(this.displayPipeline);
    render.setBindGroup(0, displayBindGroup);
    render.draw(3);
    render.end();
    this.device.queue.submit([encoder.finish()]);
  }

  renderCanvas(project, options) {
    this.sourceContext.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.sourceContext.drawImage(this.source, 0, 0, this.canvas.width, this.canvas.height);
    const sourceData = this.sourceContext.getImageData(
      0,
      0,
      this.canvas.width,
      this.canvas.height,
    );
    if (options.bypass) {
      this.context2d.putImageData(sourceData, 0, 0);
      return;
    }
    const output = new ImageData(
      new Uint8ClampedArray(sourceData.data),
      sourceData.width,
      sourceData.height,
    );
    this.gradeImageData(output, project, options);
    this.context2d.putImageData(output, 0, 0);
    if (options.split) {
      const split = Math.round(
        this.canvas.width * (options.splitPosition ?? 0.5),
      );
      this.context2d.putImageData(sourceData, 0, 0, 0, 0, split, this.canvas.height);
    }
  }

  gradeImageData(imageData, project, options = {}) {
    if (this.mode === "canvas") {
      this.gradeImageDataFast(imageData, project, options);
      return;
    }
    const data = imageData.data;
    const width = imageData.width;
    const height = imageData.height;
    for (let index = 0; index < data.length; index += 4) {
      const pixelIndex = index / 4;
      const x = (pixelIndex % width) / Math.max(1, width - 1);
      const y = Math.floor(pixelIndex / width) / Math.max(1, height - 1);
      const graded = applyGradePixel(
        [
          data[index] / 255,
          data[index + 1] / 255,
          data[index + 2] / 255,
          data[index + 3] / 255,
        ],
        project,
        { x, y, time: options.time ?? performance.now() / 1000 },
      );
      data[index] = Math.round(graded[0] * 255);
      data[index + 1] = Math.round(graded[1] * 255);
      data[index + 2] = Math.round(graded[2] * 255);
    }
  }

  gradeImageDataFast(imageData, project, options = {}) {
    const signature = cpuProjectSignature(project);
    if (
      signature !== this.cpuLutSignature ||
      project.lut.data !== this.cpuLutData
    ) {
      this.cpuLut = bakeCpuLut(project);
      this.cpuLutSignature = signature;
      this.cpuLutData = project.lut.data;
    }
    const lut = this.cpuLut;
    const data = imageData.data;
    const width = imageData.width;
    const height = imageData.height;
    const filmNode = project.nodes.find((node) => node.type === "film");
    const filmAmount = filmNode?.enabled ? filmNode.intensity : 0;
    const grainAmount = project.film.grain * filmAmount;
    const vignetteAmount = project.film.vignette * filmAmount;
    const grainScale = 2 + (1 - project.film.size) * 8;
    const seed = options.time ?? performance.now() / 1000;
    const maximum = lut.size - 1;

    for (let index = 0; index < data.length; index += 4) {
      const redPosition = (data[index] / 255) * maximum;
      const greenPosition = (data[index + 1] / 255) * maximum;
      const bluePosition = (data[index + 2] / 255) * maximum;
      const redLow = Math.floor(redPosition);
      const greenLow = Math.floor(greenPosition);
      const blueLow = Math.floor(bluePosition);
      const redHigh = Math.min(maximum, redLow + 1);
      const greenHigh = Math.min(maximum, greenLow + 1);
      const blueHigh = Math.min(maximum, blueLow + 1);
      const redMix = redPosition - redLow;
      const greenMix = greenPosition - greenLow;
      const blueMix = bluePosition - blueLow;
      const pixel = index / 4;
      const x = (pixel % width) / Math.max(1, width - 1);
      const y = Math.floor(pixel / width) / Math.max(1, height - 1);
      let grain = 0;
      if (grainAmount) {
        grain =
          (hashNoise(x * grainScale, y * grainScale, seed) - 0.5) *
          grainAmount *
          0.2;
      }
      let vignette = 1;
      if (vignetteAmount) {
        const distance = Math.hypot(x - 0.5, y - 0.5) / 0.707;
        const start = 0.25 + project.film.feather * 0.35;
        vignette =
          1 -
          Math.max(0, Math.min(1, (distance - start) / Math.max(0.05, 1 - start))) *
            vignetteAmount;
      }
      for (let channel = 0; channel < 3; channel += 1) {
        const c000 = cpuLutChannel(lut, redLow, greenLow, blueLow, channel);
        const c100 = cpuLutChannel(lut, redHigh, greenLow, blueLow, channel);
        const c010 = cpuLutChannel(lut, redLow, greenHigh, blueLow, channel);
        const c110 = cpuLutChannel(lut, redHigh, greenHigh, blueLow, channel);
        const c001 = cpuLutChannel(lut, redLow, greenLow, blueHigh, channel);
        const c101 = cpuLutChannel(lut, redHigh, greenLow, blueHigh, channel);
        const c011 = cpuLutChannel(lut, redLow, greenHigh, blueHigh, channel);
        const c111 = cpuLutChannel(lut, redHigh, greenHigh, blueHigh, channel);
        const x00 = c000 + (c100 - c000) * redMix;
        const x10 = c010 + (c110 - c010) * redMix;
        const x01 = c001 + (c101 - c001) * redMix;
        const x11 = c011 + (c111 - c011) * redMix;
        const y0 = x00 + (x10 - x00) * greenMix;
        const y1 = x01 + (x11 - x01) * greenMix;
        const value = (y0 + (y1 - y0) * blueMix + grain) * vignette;
        data[index + channel] = Math.round(Math.max(0, Math.min(1, value)) * 255);
      }
    }
  }

  renderAnalysis(project, options) {
    const width = this.analysisCanvas.width;
    const height = this.analysisCanvas.height;
    this.analysisContext.clearRect(0, 0, width, height);
    try {
      this.analysisContext.drawImage(this.source, 0, 0, width, height);
      const data = this.analysisContext.getImageData(0, 0, width, height);
      if (!options.bypass) this.gradeImageData(data, project, options);
      this.analysisContext.putImageData(data, 0, 0);
      this.analysisImageData = data;
    } catch {
      this.analysisImageData = null;
    }
  }

  async settle() {
    if (this.mode === "webgpu") await this.device.queue.onSubmittedWorkDone();
  }

  async toBlob(type = "image/png", quality = 0.94) {
    await this.settle();
    return new Promise((resolve, reject) => {
      this.canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("Canvas export failed."))),
        type,
        quality,
      );
    });
  }
}
