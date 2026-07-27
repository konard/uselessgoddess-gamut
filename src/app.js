import { CurveEditor } from "./curve-editor.js";
import { hsvToRgb, rgbToHsv } from "./color.js";
import { ProjectHistory } from "./history.js";
import { exportCube, parseCube, parseThreeDL } from "./lut.js";
import {
  baseName,
  classifyMedia,
  supportedImageExportType,
} from "./media.js";
import { GradingRenderer } from "./renderer.js";
import { ScopeView } from "./scope-view.js";
import {
  BUILT_IN_PRESETS,
  createDefaultProject,
  deserializeProject,
  reorderNode,
  serializeProject,
} from "./state.js";
import { exportVideo } from "./video-export.js";

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const escapeHtml = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;",
      })[character],
  );

const elements = {
  previewCanvas: $("#previewCanvas"),
  analysisCanvas: $("#analysisCanvas"),
  scopeCanvas: $("#scopeCanvas"),
  curveCanvas: $("#curveCanvas"),
  fileInput: $("#fileInput"),
  importButton: $("#importButton"),
  lutButton: $("#lutButton"),
  presetSelect: $("#presetSelect"),
  undoButton: $("#undoButton"),
  redoButton: $("#redoButton"),
  splitButton: $("#splitButton"),
  splitRule: $("#splitRule"),
  holdButton: $("#holdButton"),
  exportButton: $("#exportButton"),
  exportDialog: $("#exportDialog"),
  nodeStack: $("#nodeStack"),
  dropZone: $("#dropZone"),
  sourceVideo: $("#sourceVideo"),
  mediaName: $("#mediaName"),
  mediaTypeLabel: $("#mediaTypeLabel"),
  mediaDimensions: $("#mediaDimensions"),
  engineBadge: $("#engineBadge"),
  videoTransport: $("#videoTransport"),
  playButton: $("#playButton"),
  videoSeek: $("#videoSeek"),
  videoTime: $("#videoTime"),
  fitButton: $("#fitButton"),
  actualButton: $("#actualButton"),
  canvasFrame: $("#canvasFrame"),
  zoomLabel: $("#zoomLabel"),
  scopesPanel: $("#scopesPanel"),
  collapseScopes: $("#collapseScopes"),
  curveReset: $("#curveReset"),
  resetAllButton: $("#resetAllButton"),
  lutName: $("#lutName"),
  videoExportOption: $("#videoExportOption"),
  exportProgress: $("#exportProgress"),
  exportProgressLabel: $("#exportProgressLabel"),
  exportProgressValue: $("#exportProgressValue"),
  exportProgressBar: $("#exportProgressBar"),
  toastRegion: $("#toastRegion"),
};

let project = createDefaultProject();
const history = new ProjectHistory(project);
let media = {
  kind: "image",
  name: "Chromatic field study",
  width: 1920,
  height: 1080,
  source: null,
  objectUrl: null,
  isDemo: true,
};
let split = false;
let bypass = false;
let activeScope = "waveform";
let renderFrame = 0;
let videoFrameCallback = 0;
let pendingFileIntent = "any";
const wheelPositions = {
  lift: { x: 0, y: 0 },
  gamma: { x: 0, y: 0 },
  gain: { x: 0, y: 0 },
};

const renderer = new GradingRenderer(
  elements.previewCanvas,
  elements.analysisCanvas,
);
const scopeView = new ScopeView(elements.scopeCanvas);
const curveEditor = new CurveEditor(
  elements.curveCanvas,
  (updatedProject) => {
    project = updatedProject;
    scheduleRender();
  },
  (updatedProject) => {
    project = history.commit(updatedProject);
    syncHistory();
  },
);

function getPath(object, path) {
  return path.split(".").reduce((value, key) => value?.[key], object);
}

function setPath(object, path, value) {
  const keys = path.split(".");
  const property = keys.pop();
  const target = keys.reduce((current, key) => current[key], object);
  target[property] = value;
}

function updateRange(range) {
  const minimum = Number(range.min);
  const maximum = Number(range.max);
  const value = Number(range.value);
  const progress = ((value - minimum) / (maximum - minimum)) * 100;
  range.style.setProperty("--range-progress", `${progress}%`);
}

function formatControlValue(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return String(value);
  return `${number > 0 ? "+" : ""}${number.toFixed(2)}`;
}

function syncControls() {
  $$("[data-path]").forEach((input) => {
    const value = getPath(project, input.dataset.path);
    if (Number.isFinite(value)) input.value = String(value);
    if (input.type === "range") updateRange(input);
  });
  $$("[data-value]").forEach((output) => {
    output.value = formatControlValue(getPath(project, output.dataset.value));
  });
  $$("[data-tone]").forEach((input) => {
    const tone = project.split[input.dataset.tone];
    input.value = hsvToHex([tone.hue, tone.saturation, 1]);
  });
  $$(".wheel-control").forEach((control) => {
    const name = control.dataset.wheel;
    const color = project.wheels[name].color;
    const chroma = Math.max(...color) - Math.min(...color);
    let x = 0;
    let y = 0;
    if (chroma > 0.0001) {
      const minimum = Math.min(...color);
      const hue = rgbToHsv(color.map((channel) => channel - minimum))[0];
      const radius = Math.min(0.84, chroma * 0.84);
      x = Math.cos((hue / 180) * Math.PI) * radius;
      y = Math.sin((hue / 180) * Math.PI) * radius;
    }
    wheelPositions[name] = { x, y };
    const puck = $(".wheel-puck", control);
    puck.style.left = `${50 + x * 50}%`;
    puck.style.top = `${50 + y * 50}%`;
  });
  elements.lutName.textContent = project.lut.name || "Load .cube / .3dl";
  curveEditor.setProject(project);
  renderNodeStack();
  syncHistory();
}

function syncHistory() {
  elements.undoButton.disabled = !history.canUndo;
  elements.redoButton.disabled = !history.canRedo;
}

function renderNodeStack() {
  const colors = {
    wheels: "#d8ff52",
    curves: "#e5e5df",
    adjust: "#7fd5ff",
    split: "#c77aff",
    film: "#ff9268",
    lut: "#ffd65a",
  };
  elements.nodeStack.replaceChildren();
  project.nodes.forEach((node, index) => {
    const chip = document.createElement("div");
    chip.className = `node-chip${node.enabled ? "" : " disabled"}`;
    chip.style.setProperty("--node-color", colors[node.type]);
    chip.dataset.nodeId = node.id;
    const label = escapeHtml(node.label);
    chip.innerHTML = `
      <button class="node-toggle" aria-label="${node.enabled ? "Disable" : "Enable"} ${label}" aria-pressed="${node.enabled}"></button>
      <span class="node-title">${label}</span>
      <span class="node-intensity"><input class="node-slider" type="range" min="0" max="1" step="0.01" value="${node.intensity}" aria-label="${label} intensity"><span>${Math.round(node.intensity * 100)}%</span></span>
      <span class="node-arrows">
        <button data-move="-1" ${index === 0 ? "disabled" : ""} aria-label="Move ${label} earlier">◀</button>
        <button data-move="1" ${index === project.nodes.length - 1 ? "disabled" : ""} aria-label="Move ${label} later">▶</button>
      </span>
    `;
    $(".node-toggle", chip).addEventListener("click", () => {
      node.enabled = !node.enabled;
      project = history.commit(project);
      syncControls();
      scheduleRender();
    });
    const slider = $(".node-slider", chip);
    updateRange(slider);
    slider.addEventListener("input", () => {
      node.intensity = Number(slider.value);
      $(".node-intensity span", chip).textContent = `${Math.round(node.intensity * 100)}%`;
      updateRange(slider);
      scheduleRender();
    });
    slider.addEventListener("change", () => {
      project = history.commit(project);
      syncHistory();
    });
    $$("[data-move]", chip).forEach((button) => {
      button.addEventListener("click", () => {
        project = reorderNode(project, node.id, Number(button.dataset.move));
        project = history.commit(project);
        syncControls();
        scheduleRender();
      });
    });
    elements.nodeStack.append(chip);
  });
}

function scheduleRender() {
  cancelAnimationFrame(renderFrame);
  renderFrame = requestAnimationFrame(() => {
    renderer.render(project, {
      split,
      bypass,
      splitPosition: 0.5,
      time:
        media.kind === "video"
          ? elements.sourceVideo.currentTime
          : performance.now() / 1000,
    });
    scopeView.draw(renderer.analysisImageData);
  });
}

function createDemoSource() {
  const canvas = document.createElement("canvas");
  canvas.width = 1920;
  canvas.height = 1080;
  const context = canvas.getContext("2d");
  const sky = context.createLinearGradient(0, 0, 0, canvas.height);
  sky.addColorStop(0, "#0d203a");
  sky.addColorStop(0.48, "#da795a");
  sky.addColorStop(1, "#311b35");
  context.fillStyle = sky;
  context.fillRect(0, 0, canvas.width, canvas.height);

  const glow = context.createRadialGradient(1310, 320, 20, 1310, 320, 380);
  glow.addColorStop(0, "rgba(255, 245, 185, 1)");
  glow.addColorStop(0.2, "rgba(255, 166, 96, .72)");
  glow.addColorStop(1, "rgba(255, 98, 80, 0)");
  context.fillStyle = glow;
  context.fillRect(800, 0, 1000, 800);
  context.fillStyle = "#ffe8aa";
  context.beginPath();
  context.arc(1310, 320, 105, 0, Math.PI * 2);
  context.fill();

  context.fillStyle = "#26324a";
  context.beginPath();
  context.moveTo(0, 660);
  context.lineTo(280, 420);
  context.lineTo(560, 700);
  context.lineTo(850, 470);
  context.lineTo(1180, 690);
  context.lineTo(1510, 430);
  context.lineTo(1920, 700);
  context.lineTo(1920, 1080);
  context.lineTo(0, 1080);
  context.fill();

  const ground = context.createLinearGradient(0, 620, 0, 1080);
  ground.addColorStop(0, "#344b4e");
  ground.addColorStop(1, "#10171d");
  context.fillStyle = ground;
  context.beginPath();
  context.moveTo(0, 730);
  context.bezierCurveTo(400, 610, 700, 860, 1080, 720);
  context.bezierCurveTo(1450, 580, 1640, 820, 1920, 660);
  context.lineTo(1920, 1080);
  context.lineTo(0, 1080);
  context.fill();

  context.fillStyle = "rgba(239, 239, 208, .65)";
  for (let index = 0; index < 80; index += 1) {
    const x = (index * 277) % 1920;
    const y = 770 + ((index * 83) % 260);
    const radius = 1 + (index % 4);
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fill();
  }

  context.fillStyle = "#11181d";
  context.fillRect(375, 555, 12, 300);
  context.beginPath();
  context.arc(380, 520, 74, 0, Math.PI * 2);
  context.fill();
  context.beginPath();
  context.arc(330, 590, 58, 0, Math.PI * 2);
  context.fill();
  context.beginPath();
  context.arc(435, 590, 62, 0, Math.PI * 2);
  context.fill();

  context.fillStyle = "rgba(242, 240, 231, .78)";
  context.font = "500 26px monospace";
  context.fillText("DEMO FRAME / 01", 82, 100);
  context.fillStyle = "rgba(242, 240, 231, .46)";
  context.font = "18px monospace";
  context.fillText("IMPORT YOUR OWN MEDIA TO BEGIN", 82, 136);
  return canvas;
}

function updateMediaUi() {
  elements.mediaName.textContent = media.name;
  elements.mediaTypeLabel.textContent =
    media.kind === "video" ? "Video source" : media.isDemo ? "Demo still" : "Still source";
  elements.mediaDimensions.textContent = `${media.width} × ${media.height}`;
  elements.videoTransport.hidden = media.kind !== "video";
  elements.videoExportOption.disabled =
    media.kind !== "video" || !("VideoEncoder" in window);
  if (media.kind === "video") updateVideoTime();
}

function updateVideoTime() {
  const video = elements.sourceVideo;
  const duration = Number.isFinite(video.duration) ? video.duration : 0;
  elements.videoSeek.max = String(duration || 1);
  elements.videoSeek.value = String(video.currentTime || 0);
  updateRange(elements.videoSeek);
  elements.videoTime.textContent = `${formatTime(video.currentTime)} / ${formatTime(duration)}`;
  elements.playButton.textContent = video.paused ? "▶" : "❚❚";
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds)) return "00:00";
  const minutes = Math.floor(seconds / 60);
  const remainder = Math.floor(seconds % 60);
  return `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
}

function closePreviousMedia() {
  if (media.objectUrl) URL.revokeObjectURL(media.objectUrl);
  if (media.source instanceof ImageBitmap) media.source.close();
  elements.sourceVideo.pause();
  cancelVideoFrameCallback();
}

function cancelVideoFrameCallback() {
  if (
    videoFrameCallback &&
    "cancelVideoFrameCallback" in elements.sourceVideo
  ) {
    elements.sourceVideo.cancelVideoFrameCallback(videoFrameCallback);
  }
  videoFrameCallback = 0;
}

function followVideoFrames() {
  cancelVideoFrameCallback();
  const video = elements.sourceVideo;
  if ("requestVideoFrameCallback" in video) {
    const draw = () => {
      scheduleRender();
      updateVideoTime();
      if (!video.paused && !video.ended) {
        videoFrameCallback = video.requestVideoFrameCallback(draw);
      }
    };
    videoFrameCallback = video.requestVideoFrameCallback(draw);
  } else {
    const draw = () => {
      if (video.paused || video.ended) return;
      scheduleRender();
      updateVideoTime();
      videoFrameCallback = requestAnimationFrame(draw);
    };
    videoFrameCallback = requestAnimationFrame(draw);
  }
}

async function importImage(file) {
  closePreviousMedia();
  const bitmap = await createImageBitmap(file);
  media = {
    kind: "image",
    name: file.name,
    width: bitmap.width,
    height: bitmap.height,
    source: bitmap,
    objectUrl: null,
    isDemo: false,
  };
  renderer.setSource(bitmap, bitmap.width, bitmap.height);
  updateMediaUi();
  scheduleRender();
  toast("Still loaded", `${file.name} stays in this browser tab.`);
}

function waitForVideo(video) {
  return new Promise((resolve, reject) => {
    const onReady = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error("This browser cannot decode the file’s container or codec."));
    };
    const cleanup = () => {
      video.removeEventListener("loadeddata", onReady);
      video.removeEventListener("error", onError);
    };
    video.addEventListener("loadeddata", onReady, { once: true });
    video.addEventListener("error", onError, { once: true });
  });
}

async function importVideo(file) {
  closePreviousMedia();
  const objectUrl = URL.createObjectURL(file);
  const video = elements.sourceVideo;
  video.src = objectUrl;
  video.load();
  try {
    await waitForVideo(video);
  } catch (error) {
    URL.revokeObjectURL(objectUrl);
    const isMkv = file.name.toLowerCase().endsWith(".mkv");
    throw new Error(
      isMkv
        ? "This MKV uses a container or OBS codec the browser cannot decode. Try remuxing to MP4/WebM without re-encoding."
        : error.message,
    );
  }
  media = {
    kind: "video",
    name: file.name,
    width: video.videoWidth,
    height: video.videoHeight,
    source: video,
    objectUrl,
    isDemo: false,
  };
  renderer.setSource(video, video.videoWidth, video.videoHeight);
  updateMediaUi();
  scheduleRender();
  toast(
    "Video ready",
    `${file.name} is decoded locally. Audio plays in preview but is omitted from v1 exports.`,
  );
}

async function importLut(file) {
  const source = await file.text();
  const parsed = file.name.toLowerCase().endsWith(".3dl")
    ? parseThreeDL(source)
    : parseCube(source);
  project.lut = {
    name: file.name,
    intensity: 1,
    data: parsed,
  };
  project = history.commit(project);
  syncControls();
  scheduleRender();
  toast("LUT loaded", `${file.name} · ${parsed.size}³ grid`);
}

async function importPreset(file) {
  const imported = deserializeProject(await file.text());
  project = history.commit(imported);
  syncControls();
  scheduleRender();
  toast("Preset applied", `${file.name} is now in the undo history.`);
}

async function handleFile(file) {
  if (!file) return;
  try {
    const kind = classifyMedia(file);
    if (pendingFileIntent === "lut" && kind !== "lut") {
      throw new Error("Choose a .cube or .3dl LUT file.");
    }
    if (kind === "image") await importImage(file);
    else if (kind === "video") await importVideo(file);
    else if (kind === "lut") await importLut(file);
    else if (kind === "preset") await importPreset(file);
    else throw new Error("GAMUT does not recognize this file type.");
  } catch (error) {
    toast("Could not import file", error.message, "error");
  } finally {
    pendingFileIntent = "any";
    elements.fileInput.value = "";
    elements.fileInput.accept = "image/*,video/*,.mkv,.cube,.3dl,.json";
  }
}

function applyPreset(presetIndex) {
  const preset = BUILT_IN_PRESETS[Number(presetIndex)];
  if (!preset) return;
  const importedLut = project.lut;
  project = structuredClone(preset.project);
  if (importedLut.data) project.lut = importedLut;
  project = history.commit(project);
  syncControls();
  scheduleRender();
  toast("Preset applied", preset.name);
}

function undo() {
  if (!history.canUndo) return;
  project = history.undo();
  syncControls();
  scheduleRender();
}

function redo() {
  if (!history.canRedo) return;
  project = history.redo();
  syncControls();
  scheduleRender();
}

function setBypass(value) {
  bypass = value;
  elements.holdButton.classList.toggle("active", value);
  scheduleRender();
}

function toggleSplit() {
  split = !split;
  elements.splitButton.setAttribute("aria-pressed", String(split));
  elements.splitRule.hidden = !split;
  scheduleRender();
}

function hexToHsv(hex) {
  const rgb = [1, 3, 5].map((offset) =>
    Number.parseInt(hex.slice(offset, offset + 2), 16) / 255,
  );
  return rgbToHsv(rgb);
}

function hsvToHex(hsv) {
  return `#${hsvToRgb(hsv)
    .map((channel) => Math.round(channel * 255).toString(16).padStart(2, "0"))
    .join("")}`;
}

function bindRangeControls() {
  $$("[data-path]").forEach((input) => {
    input.addEventListener("input", () => {
      setPath(project, input.dataset.path, Number(input.value));
      updateRange(input);
      const output = $(`[data-value="${input.dataset.path}"]`);
      if (output) output.value = formatControlValue(input.value);
      scheduleRender();
    });
    input.addEventListener("change", () => {
      project = history.commit(project);
      syncHistory();
    });
  });
}

function bindWheels() {
  $$(".wheel-control").forEach((control) => {
    const name = control.dataset.wheel;
    const wheel = $(".color-wheel", control);
    const puck = $(".wheel-puck", control);
    let dragging = false;
    const update = (event) => {
      const bounds = wheel.getBoundingClientRect();
      let x = (event.clientX - (bounds.left + bounds.width / 2)) / (bounds.width / 2);
      let y = (event.clientY - (bounds.top + bounds.height / 2)) / (bounds.height / 2);
      const distance = Math.hypot(x, y);
      if (distance > 0.84) {
        x = (x / distance) * 0.84;
        y = (y / distance) * 0.84;
      }
      wheelPositions[name] = { x, y };
      puck.style.left = `${50 + x * 50}%`;
      puck.style.top = `${50 + y * 50}%`;
      const hue = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
      const saturation = Math.min(1, Math.hypot(x, y) / 0.84);
      const color = hsvToRgb([hue, saturation, 1]);
      const luma = color[0] * 0.2126 + color[1] * 0.7152 + color[2] * 0.0722;
      project.wheels[name].color = color.map((channel) => channel - luma);
      wheel.setAttribute(
        "aria-valuetext",
        saturation < 0.02 ? "Neutral" : `${Math.round(hue)} degrees, ${Math.round(saturation * 100)} percent`,
      );
      scheduleRender();
    };
    wheel.addEventListener("pointerdown", (event) => {
      dragging = true;
      wheel.setPointerCapture(event.pointerId);
      update(event);
    });
    wheel.addEventListener("pointermove", (event) => {
      if (dragging) update(event);
    });
    wheel.addEventListener("pointerup", () => {
      if (!dragging) return;
      dragging = false;
      project = history.commit(project);
      syncHistory();
    });
    wheel.addEventListener("keydown", (event) => {
      const step = event.shiftKey ? 0.1 : 0.03;
      const position = wheelPositions[name];
      if (event.key === "ArrowLeft") position.x -= step;
      else if (event.key === "ArrowRight") position.x += step;
      else if (event.key === "ArrowUp") position.y -= step;
      else if (event.key === "ArrowDown") position.y += step;
      else if (event.key === "Escape") {
        position.x = 0;
        position.y = 0;
      } else return;
      event.preventDefault();
      const bounds = wheel.getBoundingClientRect();
      update({
        clientX: bounds.left + bounds.width / 2 + position.x * bounds.width / 2,
        clientY: bounds.top + bounds.height / 2 + position.y * bounds.height / 2,
      });
      project = history.commit(project);
    });
  });
}

function bindToneControls() {
  $$("[data-tone]").forEach((input) => {
    const toneName = input.dataset.tone;
    input.value = hsvToHex([
      project.split[toneName].hue,
      project.split[toneName].saturation,
      1,
    ]);
    input.addEventListener("input", () => {
      const [hue, saturation] = hexToHsv(input.value);
      project.split[toneName].hue = hue;
      project.split[toneName].saturation = saturation;
      scheduleRender();
    });
    input.addEventListener("change", () => {
      project = history.commit(project);
      syncHistory();
    });
  });
}

function bindPanels() {
  $$(".control-section-heading").forEach((button) => {
    button.addEventListener("click", () => {
      const section = button.closest(".control-section");
      const collapsed = section.classList.toggle("collapsed");
      button.setAttribute("aria-expanded", String(!collapsed));
      button.lastElementChild.textContent = collapsed ? "+" : "−";
    });
  });
}

function download(blob, filename) {
  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function handleExport(type) {
  const filename = baseName(media.name);
  try {
    if (supportedImageExportType(type)) {
      const mime = supportedImageExportType(type);
      const blob = await renderer.toBlob(mime, 0.94);
      download(blob, `${filename}-graded.${type === "jpeg" ? "jpg" : type}`);
      toast("Still exported", `${elements.previewCanvas.width} × ${elements.previewCanvas.height} ${type.toUpperCase()}`);
    } else if (type === "cube") {
      const cube = exportCube(project, {
        size: 33,
        title: `${project.name} — GAMUT`,
      });
      download(new Blob([cube], { type: "text/plain" }), `${filename}-gamut.cube`);
      toast("LUT exported", "33³ baked CUBE is ready for Premiere or Resolve.");
    } else if (type === "preset") {
      download(
        new Blob([serializeProject(project)], { type: "application/json" }),
        `${filename}-gamut.json`,
      );
      toast("Preset exported", "The complete editable node stack was saved.");
    } else if (type === "video") {
      if (media.kind !== "video") throw new Error("Import a video before exporting MP4.");
      setExportProgress(true, 0, "Encoding video…");
      const blob = await exportVideo({
        renderer,
        video: elements.sourceVideo,
        project,
        onProgress: (progress) =>
          setExportProgress(true, progress, "Encoding video…"),
      });
      download(blob, `${filename}-graded.mp4`);
      setExportProgress(false);
      toast("Video exported", "MP4 video is ready. Audio is omitted in v1.");
    }
    elements.exportDialog.close();
  } catch (error) {
    setExportProgress(false);
    toast("Export failed", error.message, "error");
  }
}

function setExportProgress(visible, progress = 0, label = "") {
  elements.exportProgress.hidden = !visible;
  elements.exportProgressLabel.textContent = label;
  elements.exportProgressValue.value = `${Math.round(progress * 100)}%`;
  elements.exportProgressBar.value = progress;
  $$("[data-export]").forEach((button) => {
    button.disabled = visible || (button.dataset.export === "video" && media.kind !== "video");
  });
}

function toast(title, message, type = "success") {
  const node = document.createElement("div");
  node.className = `toast ${type}`;
  node.innerHTML = `
    <span aria-hidden="true">${type === "error" ? "!" : "✓"}</span>
    <div><strong>${escapeHtml(title)}</strong><span>${escapeHtml(message)}</span></div>
  `;
  elements.toastRegion.append(node);
  window.setTimeout(() => node.remove(), 5000);
}

function bindEvents() {
  bindRangeControls();
  bindWheels();
  bindToneControls();
  bindPanels();

  elements.importButton.addEventListener("click", () => {
    pendingFileIntent = "any";
    elements.fileInput.click();
  });
  elements.lutButton.addEventListener("click", () => {
    pendingFileIntent = "lut";
    elements.fileInput.accept = ".cube,.3dl";
    elements.fileInput.click();
  });
  elements.fileInput.addEventListener("change", () =>
    handleFile(elements.fileInput.files[0]),
  );
  for (const eventName of ["dragenter", "dragover"]) {
    elements.dropZone.addEventListener(eventName, (event) => {
      event.preventDefault();
      elements.dropZone.classList.add("dragging");
    });
  }
  for (const eventName of ["dragleave", "drop"]) {
    elements.dropZone.addEventListener(eventName, (event) => {
      event.preventDefault();
      elements.dropZone.classList.remove("dragging");
    });
  }
  elements.dropZone.addEventListener("drop", (event) =>
    handleFile(event.dataTransfer.files[0]),
  );

  elements.presetSelect.addEventListener("change", () => {
    applyPreset(elements.presetSelect.value);
    elements.presetSelect.value = "";
  });
  elements.undoButton.addEventListener("click", undo);
  elements.redoButton.addEventListener("click", redo);
  elements.splitButton.addEventListener("click", toggleSplit);
  elements.holdButton.addEventListener("pointerdown", () => setBypass(true));
  elements.holdButton.addEventListener("pointerup", () => setBypass(false));
  elements.holdButton.addEventListener("pointerleave", () => setBypass(false));

  elements.fitButton.addEventListener("click", () => {
    elements.canvasFrame.classList.remove("actual-size");
    elements.fitButton.classList.add("active");
    elements.actualButton.classList.remove("active");
    elements.zoomLabel.textContent = "Fit · 100%";
  });
  elements.actualButton.addEventListener("click", () => {
    elements.canvasFrame.classList.add("actual-size");
    elements.actualButton.classList.add("active");
    elements.fitButton.classList.remove("active");
    elements.zoomLabel.textContent = "Actual pixels";
  });

  elements.playButton.addEventListener("click", () => {
    const video = elements.sourceVideo;
    if (video.paused) video.play().catch((error) => toast("Playback failed", error.message, "error"));
    else video.pause();
  });
  elements.videoSeek.addEventListener("input", () => {
    elements.sourceVideo.currentTime = Number(elements.videoSeek.value);
    updateVideoTime();
  });
  elements.sourceVideo.addEventListener("play", () => {
    updateVideoTime();
    followVideoFrames();
  });
  elements.sourceVideo.addEventListener("pause", () => {
    updateVideoTime();
    cancelVideoFrameCallback();
    scheduleRender();
  });
  elements.sourceVideo.addEventListener("ended", updateVideoTime);
  elements.sourceVideo.addEventListener("seeked", scheduleRender);

  $$(".scope-tab").forEach((button) => {
    button.addEventListener("click", () => {
      $$(".scope-tab").forEach((tab) => {
        const active = tab === button;
        tab.classList.toggle("active", active);
        tab.setAttribute("aria-selected", String(active));
      });
      activeScope = button.dataset.scope;
      scopeView.setType(activeScope);
      scopeView.draw(renderer.analysisImageData);
    });
  });
  elements.collapseScopes.addEventListener("click", () => {
    const collapsed = elements.scopesPanel.classList.toggle("collapsed");
    elements.collapseScopes.textContent = collapsed ? "⌃" : "⌄";
    elements.collapseScopes.setAttribute(
      "aria-label",
      `${collapsed ? "Expand" : "Collapse"} scopes`,
    );
  });

  $$(".curve-channel").forEach((button) => {
    button.addEventListener("click", () => {
      $$(".curve-channel").forEach((tab) => {
        const active = tab === button;
        tab.classList.toggle("active", active);
        tab.setAttribute("aria-selected", String(active));
      });
      curveEditor.setChannel(button.dataset.channel);
    });
  });
  elements.curveReset.addEventListener("click", () => {
    const channel = $(".curve-channel.active").dataset.channel;
    project.curves[channel] = [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ];
    project = history.commit(project);
    syncControls();
    scheduleRender();
  });
  elements.resetAllButton.addEventListener("click", () => {
    const importedLut = project.lut;
    project = createDefaultProject();
    if (importedLut.data) project.lut = importedLut;
    project = history.commit(project);
    for (const position of Object.values(wheelPositions)) {
      position.x = 0;
      position.y = 0;
    }
    $$(".wheel-puck").forEach((puck) => {
      puck.style.left = "50%";
      puck.style.top = "50%";
    });
    syncControls();
    scheduleRender();
    toast("Grade reset", "The source and imported LUT were preserved.");
  });

  elements.exportButton.addEventListener("click", () =>
    elements.exportDialog.showModal(),
  );
  $$("[data-export]").forEach((button) => {
    button.addEventListener("click", () => handleExport(button.dataset.export));
  });

  window.addEventListener("keydown", (event) => {
    const modifier = event.ctrlKey || event.metaKey;
    if (modifier && event.key.toLowerCase() === "z") {
      event.preventDefault();
      if (event.shiftKey) redo();
      else undo();
    } else if (modifier && event.key.toLowerCase() === "y") {
      event.preventDefault();
      redo();
    } else if (event.key === "\\" && !event.repeat) {
      setBypass(true);
    }
  });
  window.addEventListener("keyup", (event) => {
    if (event.key === "\\") setBypass(false);
  });
}

async function initialize() {
  BUILT_IN_PRESETS.forEach((preset, index) => {
    const option = document.createElement("option");
    option.value = String(index);
    option.textContent = preset.name;
    elements.presetSelect.append(option);
  });
  bindEvents();
  syncControls();
  const engine = await renderer.initialize();
  elements.engineBadge.lastChild.textContent = ` ${engine}`;
  elements.engineBadge.title =
    engine.startsWith("WebGPU")
      ? "Compute-shader grading is active."
      : "WebGPU is unavailable; using the compatible Canvas renderer.";
  const demo = createDemoSource();
  media.source = demo;
  renderer.setSource(demo, demo.width, demo.height);
  updateMediaUi();
  scopeView.setType(activeScope);
  scheduleRender();
}

initialize().catch((error) => {
  console.error(error);
  toast("GAMUT could not start", error.message, "error");
});
