/**
 * The composited canvas is the only program output.
 * captureStream feeds recording. Stills are read from that same canvas.
 */

export class ProgramOutput {
  private stream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private stopWait: ((blob: Blob) => void) | null = null;

  constructor(private readonly canvas: HTMLCanvasElement) {}

  get recording(): boolean {
    return this.recorder?.state === "recording";
  }

  /** Sole outbound media stream. Always the canvas, never the camera. */
  getStream(): MediaStream {
    if (!this.stream) this.stream = this.canvas.captureStream(30);
    return this.stream;
  }

  captureStill(): Promise<Blob | null> {
    return new Promise((resolve) => {
      this.canvas.toBlob((blob) => resolve(blob), "image/png");
    });
  }

  startClip(): void {
    if (this.recorder) return;
    const stream = this.getStream();
    const mime = MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
      ? "video/webm;codecs=vp9"
      : MediaRecorder.isTypeSupported("video/webm")
        ? "video/webm"
        : "";
    this.chunks = [];
    this.recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    this.recorder.ondataavailable = (event) => {
      if (event.data.size > 0) this.chunks.push(event.data);
    };
    this.recorder.onstop = () => {
      const blob = new Blob(this.chunks, { type: this.recorder?.mimeType || "video/webm" });
      this.chunks = [];
      this.recorder = null;
      this.stopWait?.(blob);
      this.stopWait = null;
    };
    this.recorder.start(200);
  }

  stopClip(): Promise<Blob> {
    const recorder = this.recorder;
    if (!recorder || recorder.state === "inactive") {
      return Promise.reject(new Error("Not recording"));
    }
    return new Promise((resolve) => {
      this.stopWait = resolve;
      recorder.stop();
    });
  }
}
