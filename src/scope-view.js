import {
  calculateHistogram,
  calculateVectorscope,
  calculateWaveform,
} from "./scopes.js";

const COLORS = {
  red: "#ff625e",
  green: "#52e18e",
  blue: "#599fff",
  luma: "#d9ff52",
};

export class ScopeView {
  constructor(canvas) {
    this.canvas = canvas;
    this.context = canvas.getContext("2d");
    this.type = "waveform";
  }

  setType(type) {
    this.type = type;
  }

  draw(imageData) {
    const context = this.context;
    const { width, height } = this.canvas;
    context.clearRect(0, 0, width, height);
    context.fillStyle = "#080907";
    context.fillRect(0, 0, width, height);
    this.drawGrid();
    if (!imageData) {
      context.fillStyle = "#62665b";
      context.font = "12px monospace";
      context.textAlign = "center";
      context.fillText("NO SIGNAL", width / 2, height / 2);
      return;
    }
    if (this.type === "histogram") this.drawHistogram(imageData);
    else if (this.type === "vectorscope") this.drawVectorscope(imageData);
    else if (this.type === "parade") this.drawParade(imageData);
    else this.drawWaveform(imageData);
  }

  drawGrid() {
    const { width, height } = this.canvas;
    const context = this.context;
    context.lineWidth = 1;
    for (let row = 0; row <= 4; row += 1) {
      const y = Math.round((row / 4) * height) + 0.5;
      context.strokeStyle = row === 0 || row === 4 ? "#272a23" : "#191b17";
      context.beginPath();
      context.moveTo(0, y);
      context.lineTo(width, y);
      context.stroke();
    }
    for (let column = 0; column <= 8; column += 1) {
      const x = Math.round((column / 8) * width) + 0.5;
      context.strokeStyle = "#151713";
      context.beginPath();
      context.moveTo(x, 0);
      context.lineTo(x, height);
      context.stroke();
    }
  }

  drawWaveform(imageData) {
    const samples = calculateWaveform(
      imageData.data,
      imageData.width,
      imageData.height,
      2,
    );
    const context = this.context;
    context.globalCompositeOperation = "lighter";
    context.fillStyle = "rgba(216, 255, 82, 0.07)";
    for (const sample of samples) {
      context.fillRect(
        sample.x * this.canvas.width,
        sample.y * this.canvas.height,
        2,
        2,
      );
    }
    context.globalCompositeOperation = "source-over";
  }

  drawParade(imageData) {
    const { data, width: sourceWidth, height: sourceHeight } = imageData;
    const context = this.context;
    const channelWidth = this.canvas.width / 3;
    context.globalCompositeOperation = "lighter";
    for (let channel = 0; channel < 3; channel += 1) {
      context.fillStyle = [
        "rgba(255, 72, 67, 0.08)",
        "rgba(54, 228, 132, 0.08)",
        "rgba(65, 137, 255, 0.08)",
      ][channel];
      for (let y = 0; y < sourceHeight; y += 2) {
        for (let x = 0; x < sourceWidth; x += 2) {
          const value = data[(y * sourceWidth + x) * 4 + channel] / 255;
          context.fillRect(
            channel * channelWidth + (x / sourceWidth) * channelWidth,
            (1 - value) * this.canvas.height,
            2,
            2,
          );
        }
      }
    }
    context.globalCompositeOperation = "source-over";
    context.strokeStyle = "#34372f";
    for (let index = 1; index < 3; index += 1) {
      context.beginPath();
      context.moveTo(channelWidth * index, 0);
      context.lineTo(channelWidth * index, this.canvas.height);
      context.stroke();
    }
  }

  drawVectorscope(imageData) {
    const context = this.context;
    const size = Math.min(this.canvas.width, this.canvas.height) * 0.85;
    const centerX = this.canvas.width / 2;
    const centerY = this.canvas.height / 2;
    context.strokeStyle = "#34372f";
    context.beginPath();
    context.arc(centerX, centerY, size / 2, 0, Math.PI * 2);
    context.stroke();
    context.beginPath();
    context.moveTo(centerX - size / 2, centerY);
    context.lineTo(centerX + size / 2, centerY);
    context.moveTo(centerX, centerY - size / 2);
    context.lineTo(centerX, centerY + size / 2);
    context.stroke();
    const targets = [
      [0, "R"],
      [60, "Y"],
      [120, "G"],
      [180, "C"],
      [240, "B"],
      [300, "M"],
    ];
    context.font = "9px monospace";
    context.textAlign = "center";
    for (const [angle, label] of targets) {
      const radians = ((angle - 90) / 180) * Math.PI;
      context.fillStyle = "#62665b";
      context.fillText(
        label,
        centerX + Math.cos(radians) * size * 0.42,
        centerY + Math.sin(radians) * size * 0.42 + 3,
      );
    }
    const samples = calculateVectorscope(imageData.data, 3);
    context.globalCompositeOperation = "lighter";
    context.fillStyle = "rgba(216, 255, 82, 0.08)";
    for (const sample of samples) {
      context.fillRect(
        centerX + (sample.x - 0.5) * size,
        centerY + (sample.y - 0.5) * size,
        2,
        2,
      );
    }
    context.globalCompositeOperation = "source-over";
  }

  drawHistogram(imageData) {
    const histogram = calculateHistogram(imageData.data);
    const context = this.context;
    const channels = ["red", "green", "blue", "luma"];
    const maximum = Math.max(
      ...channels.flatMap((channel) => Array.from(histogram[channel])),
      1,
    );
    context.globalCompositeOperation = "lighter";
    for (const channel of channels) {
      context.strokeStyle = COLORS[channel];
      context.globalAlpha = channel === "luma" ? 0.5 : 0.8;
      context.lineWidth = channel === "luma" ? 1 : 2;
      context.beginPath();
      histogram[channel].forEach((count, index) => {
        const x = (index / 255) * this.canvas.width;
        const normalized = Math.log1p(count) / Math.log1p(maximum);
        const y = this.canvas.height - normalized * this.canvas.height * 0.92;
        if (index === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
      });
      context.stroke();
    }
    context.globalAlpha = 1;
    context.globalCompositeOperation = "source-over";
  }
}
