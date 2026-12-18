/**
 * The only module allowed to touch the camera track or a raw video element.
 * The element is never attached to the document, never captured, and never returned.
 */

type Pump = () => void;

export class CaptureSession {
  private kind: "idle" | "camera" | "file" = "idle";
  private stream: MediaStream | null = null;
  private video: HTMLVideoElement | null = null;
  private reader: ReadableStreamDefaultReader<VideoFrame> | null = null;
  private latestFrame: VideoFrame | null = null;
  private pendingBitmap: ImageBitmap | null = null;
  private open = false;
  private pumpToken = 0;
  private seeking = false;
  /** After a seek, ignore further decoded frames so the stepped picture stays. */
  private hold = false;

  /** True while a file seek is waiting for the decoded frame. */
  get isSeeking(): boolean {
    return this.seeking;
  }

  get sourceKind(): "idle" | "camera" | "file" {
    return this.kind;
  }

  async openCamera(): Promise<void> {
    this.close();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: "user" },
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30 },
        },
      });
      this.stream = stream;
      this.kind = "camera";
      this.open = true;
      const track = stream.getVideoTracks()[0];
      if (!track) throw new Error("The camera did not provide a video track.");
      if (typeof MediaStreamTrackProcessor !== "undefined") {
        const processor = new MediaStreamTrackProcessor({ track });
        this.reader = processor.readable.getReader();
        void this.pumpFrames(this.pumpToken);
        return;
      }
      await this.playDetached(stream, this.pumpToken);
    } catch (error) {
      this.close();
      throw error;
    }
  }

  async openFile(url: string): Promise<void> {
    this.close();
    try {
      this.kind = "file";
      this.open = true;
      const video = document.createElement("video");
      video.muted = true;
      video.defaultMuted = true;
      video.playsInline = true;
      video.loop = true;
      video.preload = "auto";
      video.src = url;
      this.video = video;
      addEventListener("vs-freeze", this.onFreeze);
      await video.play();
      this.scheduleFile(this.pumpToken);
    } catch (error) {
      const unavailable = this.video?.error != null;
      this.close();
      if (unavailable) {
        throw new Error("That clip is not on this page. Start the camera, or open ?input= with a video served from this origin.");
      }
      throw error;
    }
  }

  /** Media clock for a file. Cameras return null so the blend stays on wall time. */
  mediaClock(): { time: number; duration: number } | null {
    if (this.kind !== "file" || !this.video) return null;
    const duration = this.video.duration;
    return {
      time: this.video.currentTime,
      duration: Number.isFinite(duration) ? duration : 0,
    };
  }

  /**
   * Pause on `time`, wait until that frame is decoded, and queue it as the
   * next bitmap. Headless stepping awaits this before segmenting.
   */
  seekFile(time: number): Promise<void> {
    const video = this.video;
    if (!video || !this.open || this.kind !== "file") return Promise.resolve();
    this.seeking = true;
    this.hold = true;
    return new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        createImageBitmap(video)
          .then((bitmap) => {
            this.seeking = false;
            if (!this.open) {
              bitmap.close();
              resolve();
              return;
            }
            this.pendingBitmap?.close();
            this.pendingBitmap = bitmap;
            resolve();
          })
          .catch(() => {
            this.seeking = false;
            resolve();
          });
      };
      const arm = () => {
        if (typeof video.requestVideoFrameCallback === "function") {
          const timer = window.setTimeout(finish, 150);
          video.requestVideoFrameCallback(() => {
            window.clearTimeout(timer);
            finish();
          });
        } else {
          finish();
        }
      };
      video.pause();
      if (Math.abs(video.currentTime - time) < 1e-3 && video.readyState >= 2) {
        arm();
        return;
      }
      const onSeeked = () => arm();
      video.addEventListener("seeked", onSeeked, { once: true });
      try {
        video.currentTime = time;
      } catch {
        video.removeEventListener("seeked", onSeeked);
        this.seeking = false;
        resolve();
      }
    });
  }

  async take(): Promise<ImageBitmap | null> {
    if (this.seeking) return null;
    if (this.latestFrame) {
      const frame = this.latestFrame;
      this.latestFrame = null;
      try {
        return await createImageBitmap(frame);
      } finally {
        frame.close();
      }
    }
    if (this.pendingBitmap) {
      const bitmap = this.pendingBitmap;
      this.pendingBitmap = null;
      return bitmap;
    }
    return null;
  }

  close(): void {
    this.open = false;
    this.seeking = false;
    this.hold = false;
    this.pumpToken++;
    this.reader?.cancel().catch(() => undefined);
    this.reader = null;
    this.latestFrame?.close();
    this.latestFrame = null;
    this.pendingBitmap?.close();
    this.pendingBitmap = null;
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    if (this.video) {
      removeEventListener("vs-freeze", this.onFreeze);
      this.video.pause();
      this.video.removeAttribute("src");
      this.video.load();
      this.video = null;
    }
    this.kind = "idle";
  }

  private async pumpFrames(token: number): Promise<void> {
    const reader = this.reader;
    if (!reader) return;
    try {
      while (this.open && token === this.pumpToken) {
        const { done, value } = await reader.read();
        if (done || !value) break;
        if (!this.open || token !== this.pumpToken) {
          value.close();
          break;
        }
        this.latestFrame?.close();
        this.latestFrame = value;
      }
    } catch {
      // Closing the reader rejects the pending read. That is the stop path.
    }
  }

  /** A test freezes one file frame without putting the raw video in the page. */
  private onFreeze = (event: Event): void => {
    const time = (event as CustomEvent<number>).detail;
    if (typeof time !== "number") return;
    void this.seekFile(time);
  };

  private async playDetached(stream: MediaStream, token: number): Promise<void> {
    const video = document.createElement("video");
    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    video.srcObject = stream;
    this.video = video;
    await video.play();
    this.scheduleFile(token);
  }

  private scheduleFile(token: number): void {
    const video = this.video;
    if (!video) return;
    const pump: Pump = () => {
      if (!this.open || token !== this.pumpToken || this.video !== video) return;
      createImageBitmap(video)
        .then((bitmap) => {
          if (!this.open || token !== this.pumpToken || this.seeking || this.hold) {
            bitmap.close();
            return;
          }
          this.pendingBitmap?.close();
          this.pendingBitmap = bitmap;
        })
        .catch(() => undefined);
      if ("requestVideoFrameCallback" in video) {
        video.requestVideoFrameCallback(() => pump());
      } else {
        requestAnimationFrame(pump);
      }
    };
    pump();
  }
}
