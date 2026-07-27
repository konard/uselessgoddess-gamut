const COLORS = {
  master: "#e9eadf",
  red: "#ff726c",
  green: "#64e59b",
  blue: "#61a8ff",
};

const clamp = (value) => Math.max(0, Math.min(1, value));

export class CurveEditor {
  constructor(canvas, onInput, onCommit) {
    this.canvas = canvas;
    this.context = canvas.getContext("2d");
    this.onInput = onInput;
    this.onCommit = onCommit;
    this.channel = "master";
    this.project = null;
    this.dragIndex = -1;
    canvas.addEventListener("pointerdown", (event) => this.pointerDown(event));
    canvas.addEventListener("pointermove", (event) => this.pointerMove(event));
    canvas.addEventListener("pointerup", () => this.pointerUp());
    canvas.addEventListener("pointercancel", () => this.pointerUp());
    canvas.addEventListener("dblclick", (event) => this.doubleClick(event));
  }

  setProject(project) {
    this.project = project;
    this.draw();
  }

  setChannel(channel) {
    this.channel = channel;
    this.draw();
  }

  pointFromEvent(event) {
    const bounds = this.canvas.getBoundingClientRect();
    return {
      x: clamp((event.clientX - bounds.left) / bounds.width),
      y: clamp(1 - (event.clientY - bounds.top) / bounds.height),
    };
  }

  nearestIndex(point, maximumPixels = 14) {
    const points = this.project.curves[this.channel];
    const bounds = this.canvas.getBoundingClientRect();
    let nearest = -1;
    let nearestDistance = Infinity;
    points.forEach((candidate, index) => {
      const distance = Math.hypot(
        (candidate.x - point.x) * bounds.width,
        (candidate.y - point.y) * bounds.height,
      );
      if (distance < nearestDistance && distance <= maximumPixels) {
        nearest = index;
        nearestDistance = distance;
      }
    });
    return nearest;
  }

  pointerDown(event) {
    if (!this.project) return;
    this.canvas.setPointerCapture(event.pointerId);
    const point = this.pointFromEvent(event);
    let index = this.nearestIndex(point);
    if (index < 0) {
      this.project.curves[this.channel].push(point);
      this.project.curves[this.channel].sort((a, b) => a.x - b.x);
      index = this.project.curves[this.channel].indexOf(point);
      this.onInput(this.project);
    }
    this.dragIndex = index;
    this.draw();
  }

  pointerMove(event) {
    if (this.dragIndex < 0 || !this.project) return;
    const point = this.pointFromEvent(event);
    const points = this.project.curves[this.channel];
    const endpoint = this.dragIndex === 0 || this.dragIndex === points.length - 1;
    const previous = points[this.dragIndex - 1];
    const next = points[this.dragIndex + 1];
    points[this.dragIndex] = {
      x: endpoint
        ? points[this.dragIndex].x
        : Math.max(previous.x + 0.002, Math.min(next.x - 0.002, point.x)),
      y: point.y,
    };
    this.onInput(this.project);
    this.draw();
  }

  pointerUp() {
    if (this.dragIndex < 0) return;
    this.dragIndex = -1;
    this.onCommit(this.project);
  }

  doubleClick(event) {
    if (!this.project) return;
    const points = this.project.curves[this.channel];
    const index = this.nearestIndex(this.pointFromEvent(event), 18);
    if (index <= 0 || index >= points.length - 1) return;
    points.splice(index, 1);
    this.dragIndex = -1;
    this.onInput(this.project);
    this.onCommit(this.project);
    this.draw();
  }

  draw() {
    if (!this.project) return;
    const { width, height } = this.canvas;
    const context = this.context;
    context.clearRect(0, 0, width, height);
    context.fillStyle = "#0e0f0d";
    context.fillRect(0, 0, width, height);
    context.lineWidth = 1;
    for (let index = 0; index <= 4; index += 1) {
      const x = Math.round((index / 4) * width) + 0.5;
      const y = Math.round((index / 4) * height) + 0.5;
      context.strokeStyle = index === 0 || index === 4 ? "#34372f" : "#242620";
      context.beginPath();
      context.moveTo(x, 0);
      context.lineTo(x, height);
      context.moveTo(0, y);
      context.lineTo(width, y);
      context.stroke();
    }
    context.strokeStyle = "#2f322b";
    context.setLineDash([5, 7]);
    context.beginPath();
    context.moveTo(0, height);
    context.lineTo(width, 0);
    context.stroke();
    context.setLineDash([]);

    const points = this.project.curves[this.channel];
    context.strokeStyle = COLORS[this.channel];
    context.lineWidth = 3;
    context.beginPath();
    points.forEach((point, index) => {
      const x = point.x * width;
      const y = (1 - point.y) * height;
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    });
    context.stroke();

    points.forEach((point, index) => {
      context.beginPath();
      context.arc(point.x * width, (1 - point.y) * height, 6, 0, Math.PI * 2);
      context.fillStyle = index === this.dragIndex ? COLORS[this.channel] : "#11120f";
      context.fill();
      context.strokeStyle = COLORS[this.channel];
      context.lineWidth = 2;
      context.stroke();
    });
  }
}
