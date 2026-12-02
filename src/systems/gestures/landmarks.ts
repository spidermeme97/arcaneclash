// Indici dei 21 punti di MediaPipe Hand Landmarker.
export const LM = {
  WRIST: 0,
  THUMB_CMC: 1,
  THUMB_MCP: 2,
  THUMB_IP: 3,
  THUMB_TIP: 4,
  INDEX_MCP: 5,
  INDEX_PIP: 6,
  INDEX_DIP: 7,
  INDEX_TIP: 8,
  MIDDLE_MCP: 9,
  MIDDLE_PIP: 10,
  MIDDLE_DIP: 11,
  MIDDLE_TIP: 12,
  RING_MCP: 13,
  RING_PIP: 14,
  RING_DIP: 15,
  RING_TIP: 16,
  PINKY_MCP: 17,
  PINKY_PIP: 18,
  PINKY_DIP: 19,
  PINKY_TIP: 20,
} as const;

/** Segmenti dello scheletro (per disegnarlo e per la mano 3D). */
export const HAND_BONES: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
];

/** [mcp, pip, dip, tip] per indice, medio, anulare, mignolo */
export const FINGERS = [
  [5, 6, 7, 8],
  [9, 10, 11, 12],
  [13, 14, 15, 16],
  [17, 18, 19, 20],
] as const;

export function dist3(a: Float32Array, i: number, j: number): number {
  const dx = a[i * 3]! - a[j * 3]!;
  const dy = a[i * 3 + 1]! - a[j * 3 + 1]!;
  const dz = a[i * 3 + 2]! - a[j * 3 + 2]!;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

export function dist2(a: Float32Array, i: number, j: number, aspect = 1): number {
  const dx = (a[i * 3]! - a[j * 3]!) * aspect;
  const dy = a[i * 3 + 1]! - a[j * 3 + 1]!;
  return Math.sqrt(dx * dx + dy * dy);
}
