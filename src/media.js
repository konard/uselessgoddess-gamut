const extensionOf = (name = "") => name.toLowerCase().split(".").at(-1);

export function classifyMedia(file) {
  const extension = extensionOf(file.name);
  if (
    file.type?.startsWith("image/") ||
    ["png", "jpg", "jpeg", "webp", "gif", "avif"].includes(extension)
  ) {
    return "image";
  }
  if (
    file.type?.startsWith("video/") ||
    ["mp4", "webm", "mkv", "mov", "m4v"].includes(extension)
  ) {
    return "video";
  }
  if (["cube", "3dl"].includes(extension)) return "lut";
  if (extension === "json" || file.type === "application/json") return "preset";
  return "unknown";
}

export function supportedImageExportType(format) {
  const normalized = format.toLowerCase();
  if (normalized === "jpg" || normalized === "jpeg") return "image/jpeg";
  if (normalized === "png") return "image/png";
  if (normalized === "webp") return "image/webp";
  return null;
}

export function baseName(name = "gamut-grade") {
  return name.replace(/\.[^.]+$/, "").replace(/[^\w-]+/g, "-") || "gamut-grade";
}
