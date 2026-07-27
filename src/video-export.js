import { ArrayBufferTarget, Muxer } from "mp4-muxer";

function seek(video, time) {
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(
      () => reject(new Error("The browser could not seek this video.")),
      10_000,
    );
    const finish = () => {
      window.clearTimeout(timeout);
      resolve();
    };
    video.addEventListener("seeked", finish, { once: true });
    video.currentTime = time;
    if (Math.abs(video.currentTime - time) < 0.0001) {
      video.removeEventListener("seeked", finish);
      finish();
    }
  });
}

export async function exportVideo({
  renderer,
  video,
  project,
  frameRate = 30,
  onProgress = () => {},
}) {
  if (!("VideoEncoder" in window) || !("VideoFrame" in window)) {
    throw new Error("WebCodecs video export is unavailable in this browser.");
  }
  if (!Number.isFinite(video.duration) || video.duration <= 0) {
    throw new Error("The video duration is unavailable, so it cannot be exported.");
  }

  const width = Math.max(2, Math.floor(renderer.canvas.width / 2) * 2);
  const height = Math.max(2, Math.floor(renderer.canvas.height / 2) * 2);
  const config = {
    codec: "avc1.42001f",
    width,
    height,
    bitrate: Math.min(24_000_000, Math.max(3_000_000, width * height * 5)),
    framerate: frameRate,
    latencyMode: "quality",
    avc: { format: "avc" },
  };
  const support = await VideoEncoder.isConfigSupported(config);
  if (!support.supported) {
    throw new Error("This device does not provide an H.264 WebCodecs encoder.");
  }

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec: "avc", width, height, frameRate },
    fastStart: "in-memory",
  });
  let encoderError;
  const encoder = new VideoEncoder({
    output: (chunk, metadata) => muxer.addVideoChunk(chunk, metadata),
    error: (error) => {
      encoderError = error;
    },
  });
  encoder.configure(support.config);

  const frameCanvas = document.createElement("canvas");
  frameCanvas.width = width;
  frameCanvas.height = height;
  const frameContext = frameCanvas.getContext("2d");
  const frameCount = Math.max(1, Math.ceil(video.duration * frameRate));
  const previousTime = video.currentTime;
  const wasPlaying = !video.paused;
  video.pause();

  try {
    for (let index = 0; index < frameCount; index += 1) {
      if (encoderError) throw encoderError;
      const time = Math.min(video.duration - 0.0001, index / frameRate);
      await seek(video, time);
      renderer.render(project, { time });
      await renderer.settle();
      frameContext.drawImage(renderer.canvas, 0, 0, width, height);
      const timestamp = Math.round((index / frameRate) * 1_000_000);
      const frame = new VideoFrame(frameCanvas, {
        timestamp,
        duration: Math.round(1_000_000 / frameRate),
      });
      encoder.encode(frame, {
        keyFrame: index % (frameRate * 2) === 0,
      });
      frame.close();
      if (encoder.encodeQueueSize > 12) {
        await new Promise((resolve) => {
          encoder.addEventListener("dequeue", resolve, { once: true });
        });
      }
      onProgress((index + 1) / frameCount);
    }
    await encoder.flush();
    if (encoderError) throw encoderError;
    muxer.finalize();
    return new Blob([target.buffer], { type: "video/mp4" });
  } finally {
    encoder.close();
    await seek(video, Math.min(previousTime, video.duration - 0.0001)).catch(
      () => {},
    );
    renderer.render(project, { time: video.currentTime });
    if (wasPlaying) video.play().catch(() => {});
  }
}
