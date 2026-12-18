/**
 * Which set plate is allowed to reach the compositor.
 * A newer request invalidates an older decode, so the default loft cannot
 * finish after the selected set and paint frame 0.
 */
export type PlateGate = {
  token: number;
  uploadedId: string | null;
  pending: Promise<void>;
};

export function createPlateGate(): PlateGate {
  return { token: 0, uploadedId: null, pending: Promise.resolve() };
}

export function requestPlate(
  gate: PlateGate,
  id: string,
  load: (token: number) => Promise<void>,
): Promise<void> {
  const token = ++gate.token;
  const job = load(token).then(() => {
    if (token === gate.token) gate.uploadedId = id;
  });
  gate.pending = job;
  return job;
}

export function plateIsCurrent(gate: PlateGate, id: string): boolean {
  return gate.uploadedId === id;
}

/** Fetch, decode, and return a bitmap. The caller uploads it and then closes it. */
export async function decodePlateBitmap(blob: Blob): Promise<ImageBitmap> {
  if (typeof Image !== "undefined" && typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
    const img = new Image();
    const objectUrl = URL.createObjectURL(blob);
    try {
      img.src = objectUrl;
      await img.decode();
      return await createImageBitmap(img);
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }
  return createImageBitmap(blob);
}
