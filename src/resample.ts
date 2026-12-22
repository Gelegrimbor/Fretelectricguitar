/** 44.1 kHz to 22.05 kHz with a small smoothing filter. */
export function halfRate(x: Float32Array) {
  const out = new Float32Array(x.length >> 1)
  for (let i = 0; i < out.length; i++) { const k = 2 * i; out[i] = 0.5 * x[k] + 0.29 * ((x[k - 1] ?? 0) + (x[k + 1] ?? 0)) - 0.04 * ((x[k - 3] ?? 0) + (x[k + 3] ?? 0)) }
  return out
}
