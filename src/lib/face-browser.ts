/**
 * Face detection + embedding entirely in the browser, using the same
 * InsightFace models (buffalo_s) that indexed the dataset server-side:
 *
 *   det_500m.onnx   -> SCRFD detection (boxes + 5-point landmarks)
 *   w600k_mbf.onnx  -> ArcFace 512-d embedding (MobileFaceNet backbone)
 *
 * The preprocessing, SCRFD anchor/boundingbox decoding, NMS, landmark-based
 * similarity alignment (norm_crop) and ArcFace normalization mirror the
 * upstream Python implementation so embeddings match the server index.
 */
import * as ort from "onnxruntime-web";

export type BrowserFace = {
  bbox: [number, number, number, number];
  detScore: number;
  kps: number[][]; // 5 x [x, y]
  embedding: Float32Array; // 512-d, L2-normalised
};

type Row = { x: number; y: number };

// ArcFace reference landmarks for a 112x112 aligned crop.
const ARCFACE_DST = [
  [38.2946, 51.6963],
  [73.5318, 51.5014],
  [56.0252, 71.7366],
  [41.5493, 92.3655],
  [70.7299, 92.2041],
] as const;

const DET_MODEL = "/models/det_500m.onnx";
const REC_MODEL = "/models/w600k_mbf.onnx";
// det_500m: fmc=3, feat_stride_fpn=[8,16,32], num_anchors=2, use_kps=true
const STRIDES = [8, 16, 32];
const NUM_ANCHORS = 2;
const NMS_THRESH = 0.4;
const DET_THRESH = 0.4;
const DET_SIZE = 640;

let detSession: ort.InferenceSession | null = null;
let recSession: ort.InferenceSession | null = null;
let loadPromise: Promise<void> | null = null;

const execProviders: string[] = [];

async function initOrt() {
  if (typeof window === "undefined") return;
  ort.env.wasm.wasmPaths = "/wasm/";
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    // Prefer WebGPU (fast) and fall back to WASM automatically.
    detSession = await ort.InferenceSession.create(DET_MODEL, {
      executionProviders: execProviders,
      graphOptimizationLevel: "all",
    });
    recSession = await ort.InferenceSession.create(REC_MODEL, {
      executionProviders: execProviders,
      graphOptimizationLevel: "all",
    });
  })();
  return loadPromise;
}

/** Build a padded (target x target) NCHW blob keeping aspect ratio. */
function resizedBlob(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  target: number,
): { blob: Float32Array; scale: number; padW: number; padH: number } {
  const ratio = h / w;
  let newW = target;
  let newH = target;
  if (ratio > 1) {
    newH = target;
    newW = Math.round(target / ratio);
  } else {
    newW = target;
    newH = Math.round(target * ratio);
  }
  const scale = newH / h;
  const area = target * target;
  const data = new Float32Array(3 * area);
  // padding (pixel value 0) -> (0 - 127.5) / 128.0, matching cv2 NPZ letterbox
  data.fill((0 - 127.5) / 128.0);
  // bilinear resize into top-left of padded canvas, NCHW layout: c*H*W + y*W + x
  for (let c = 0; c < 3; c++) {
    const plane = c * area;
    for (let y = 0; y < newH; y++) {
      const srcY = (y + 0.5) / scale - 0.5;
      const y0 = Math.max(0, Math.floor(srcY));
      const y1 = Math.min(h - 1, y0 + 1);
      const fy = srcY - y0;
      for (let x = 0; x < newW; x++) {
        const srcX = (x + 0.5) / scale - 0.5;
        const x0 = Math.max(0, Math.floor(srcX));
        const x1 = Math.min(w - 1, x0 + 1);
        const fx = srcX - x0;
        const p00 = rgba[(y0 * w + x0) * 4 + c];
        const p01 = rgba[(y0 * w + x1) * 4 + c];
        const p10 = rgba[(y1 * w + x0) * 4 + c];
        const p11 = rgba[(y1 * w + x1) * 4 + c];
        const top = p00 * (1 - fx) + p01 * fx;
        const bot = p10 * (1 - fx) + p11 * fx;
        const v = top * (1 - fy) + bot * fy;
        data[plane + y * target + x] = (v - 127.5) / 128.0;
      }
    }
  }
  return { blob: data, scale, padW: w, padH: h };
}

function generateAnchors(height: number, width: number, stride: number): Row[] {
  const centers: Row[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      for (let a = 0; a < NUM_ANCHORS; a++) {
        centers.push({ x: x * stride, y: y * stride });
      }
    }
  }
  return centers;
}

/** distance2bbox + distance2kps in one pass (see insightface scrfd.py). */
function decodePredictions(
  scores: Float32Array,
  bbox: Float32Array,
  kps: Float32Array,
  centers: Row[],
  stride: number,
  threshold: number,
): { boxes: number[][]; kpsOut: number[][][]; scoresOut: number[] } {
  const boxes: number[][] = [];
  const kpsOut: number[][][] = [];
  const scoresOut: number[] = [];
  for (let i = 0; i < centers.length; i++) {
    const s = scores[i * 1];
    if (s < threshold) continue;
    const cx = centers[i].x;
    const cy = centers[i].y;
    const b = i * 4;
    const boxes_i = [
      cx - bbox[b] * stride,
      cy - bbox[b + 1] * stride,
      cx + bbox[b + 2] * stride,
      cy + bbox[b + 3] * stride,
    ];
    const k = i * 10;
    const kps_i: number[][] = [];
    for (let j = 0; j < 5; j++) {
      kps_i.push([cx + kps[k + j * 2] * stride, cy + kps[k + j * 2 + 1] * stride]);
    }
    boxes.push(boxes_i);
    kpsOut.push(kps_i);
    scoresOut.push(s);
  }
  return { boxes, kpsOut, scoresOut };
}

function nms(boxes: number[][], scores: number[], thresh: number): number[] {
  const order = scores.map((_, i) => i).sort((a, b) => scores[b] - scores[a]);
  const keep: number[] = [];
  while (order.length) {
    const i = order.shift()!;
    keep.push(i);
    const [x1, y1, x2, y2] = boxes[i];
    const area = (x2 - x1 + 1) * (y2 - y1 + 1);
    for (let k = order.length - 1; k >= 0; k--) {
      const j = order[k];
      const [xx1, yy1, xx2, yy2] = boxes[j];
      const ix1 = Math.max(x1, xx1);
      const iy1 = Math.max(y1, yy1);
      const ix2 = Math.min(x2, xx2);
      const iy2 = Math.min(y2, yy2);
      const iw = Math.max(0, ix2 - ix1 + 1);
      const ih = Math.max(0, iy2 - iy1 + 1);
      const inter = iw * ih;
      const ovr = inter / (area + (xx2 - xx1 + 1) * (yy2 - yy1 + 1) - inter + 1e-9);
      if (ovr > thresh) order.splice(k, 1);
    }
  }
  return keep;
}

/** Compute the 2x3 warp matrix mapping landmark -> arcface_dst (skimage Umeyama). */
function similarityTransform(src: Row[], dst: Row[]): number[] {
  const n = src.length;
  let srcX = 0,
    srcY = 0,
    dstX = 0,
    dstY = 0;
  for (let i = 0; i < n; i++) {
    srcX += src[i].x;
    srcY += src[i].y;
    dstX += dst[i].x;
    dstY += dst[i].y;
  }
  srcX /= n;
  srcY /= n;
  dstX /= n;
  dstY /= n;
  let cov00 = 0,
    cov01 = 0,
    cov10 = 0,
    cov11 = 0;
  let srcVar = 0;
  for (let i = 0; i < n; i++) {
    const sx = src[i].x - srcX;
    const sy = src[i].y - srcY;
    const dx = dst[i].x - dstX;
    const dy = dst[i].y - dstY;
    // skimage: A = dst_demean.T @ src_demean / n
    cov00 += dx * sx;
    cov01 += dx * sy;
    cov10 += dy * sx;
    cov11 += dy * sy;
    srcVar += sx * sx + sy * sy;
  }
  cov00 /= n;
  cov01 /= n;
  cov10 /= n;
  cov11 /= n;
  srcVar /= n;
  // SVD of [[cov00,cov01],[cov10,cov11]]
  const { u, s, v } = svd2x2(cov00, cov01, cov10, cov11);
  // skimage: A = U diag(S) V, reflection when det(A)<0 => d[-1] = -1,
  // R = U diag(d) V, scale = (S @ d) / var(src)
  const detA = cov00 * cov11 - cov01 * cov10;
  const d1 = detA < 0 ? -1 : 1;
  const scale = (s[0] + d1 * s[1]) / (srcVar + 1e-9);
  // apply diag(d) as a column flip on U
  const u0 = d1 < 0 ? [u[0].slice(), u[1].slice()] : u;
  if (d1 < 0) {
    u0[0][1] *= -1;
    u0[1][1] *= -1;
  }
  // R = U diag(d) Vh
  const r00 = u0[0][0] * v[0][0] + u0[0][1] * v[1][0];
  const r01 = u0[0][0] * v[0][1] + u0[0][1] * v[1][1];
  const r10 = u0[1][0] * v[0][0] + u0[1][1] * v[1][0];
  const r11 = u0[1][0] * v[0][1] + u0[1][1] * v[1][1];
  // t = dst_mean - scale * R * src_mean
  const tx = dstX - scale * (r00 * srcX + r01 * srcY);
  const ty = dstY - scale * (r10 * srcX + r11 * srcY);
  return [scale * r00, scale * r01, tx, scale * r10, scale * r11, ty];
}

/** 2x2 SVD via eigendecomposition of A^T A (analytic). */
function svd2x2(
  a: number,
  b: number,
  c: number,
  d: number,
): { u: number[][]; s: number[]; v: number[][] } {
  const e = a * a + c * c;
  const f = a * b + c * d;
  const g = b * b + d * d;
  const disc = Math.sqrt(Math.max(0, (e - g) * (e - g) + 4 * f * f));
  const l1 = (e + g + disc) / 2;
  const l2 = (e + g - disc) / 2;
  const s1 = Math.sqrt(Math.max(1e-12, l1));
  const s2 = Math.sqrt(Math.max(1e-12, l2));
  // eigenvector for l1 (largest): solve (A^T A - l1 I) v = 0
  let v1: number[];
  if (Math.abs(f) > 1e-9) {
    v1 = [l1 - g, f];
  } else {
    v1 = [1, 0];
  }
  const v1n = Math.hypot(v1[0], v1[1]) || 1;
  v1 = [v1[0] / v1n, v1[1] / v1n];
  const v2 = [-v1[1], v1[0]];
  const V = [v1, v2] as number[][]; // rows are eigenvectors
  // U = A v / sigma
  const col1 = [a * v1[0] + b * v1[1], c * v1[0] + d * v1[1]];
  const col2 = [a * v2[0] + b * v2[1], c * v2[0] + d * v2[1]];
  const U0 = [[], []] as number[][];
  U0[0][0] = col1[0] / s1;
  U0[0][1] = col2[0] / s2;
  U0[1][0] = col1[1] / s1;
  U0[1][1] = col2[1] / s2;
  return { u: U0 as number[][], s: [s1, s2], v: V };
}

async function loadCanvas(file: File | Blob): Promise<{ rgba: Uint8ClampedArray; w: number; h: number }> {
  const bmp = await createImageBitmap(file);
  const { width: w, height: h } = bmp;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0);
  const { data } = ctx.getImageData(0, 0, w, h);
  return { rgba: data, w, h };
}

export async function loadFaceModels(): Promise<void> {
  await initOrt();
}

export async function detectFaces(
  file: File | Blob,
): Promise<{ faces: BrowserFace[]; image: { w: number; h: number } }> {
  await initOrt();
  const { rgba, w, h } = await loadCanvas(file);

  // 1) detection
  const { blob, scale } = resizedBlob(rgba, w, h, DET_SIZE);
  const detName = detSession!.inputNames[0];
  const feeds2: Record<string, ort.Tensor> = {
    [detName]: new ort.Tensor("float32", blob, [1, 3, DET_SIZE, DET_SIZE]),
  };
  const outputs = await detSession!.run(feeds2);

  // SCRFD decode over 3 strides
  const allBoxes: number[][] = [];
  const allKps: number[][][] = [];
  const allScores: number[] = [];
  for (let si = 0; si < STRIDES.length; si++) {
    const stride = STRIDES[si];
    const fh = Math.floor(DET_SIZE / stride);
    const centers = generateAnchors(fh, fh, stride);
    const out = sessionOutputs(outputs, si);
    const { boxes, kpsOut, scoresOut } = decodePredictions(out.scores, out.bbox, out.kps, centers, stride, DET_THRESH);
    allBoxes.push(...boxes);
    allKps.push(...kpsOut);
    allScores.push(...scoresOut);
  }

  const keep = nms(allBoxes, allScores, NMS_THRESH);

  const faces: BrowserFace[] = [];
  for (const idx of keep) {
    const b = allBoxes[idx];
    const box = [
      b[0] / scale,
      b[1] / scale,
      b[2] / scale,
      b[3] / scale,
    ] as [number, number, number, number];
    const kps = allKps[idx].map((p) => [p[0] / scale, p[1] / scale]);

    // 2) alignment + embedding
    const emb = await embedFace(rgba, w, h, kps);
    faces.push({ bbox: box, detScore: allScores[idx], kps, embedding: emb });
  }
  return { faces, image: { w, h } };
}

// helpers
function sessionOutputs(
  outputs: Record<string, ort.Tensor>,
  si: number,
): { scores: Float32Array; bbox: Float32Array; kps: Float32Array } {
  const names = Object.keys(outputs);
  // det outputs: [s, s, s, b, b, b, k, k, k] after scores (fmc=3)
  const s = outputs[names[si]].data as Float32Array;
  const b = outputs[names[si + 3]].data as Float32Array;
  const k = outputs[names[si + 6]].data as Float32Array;
  return { scores: s, bbox: b, kps: k };
}

async function embedFace(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  kps: number[][],
): Promise<Float32Array> {
  // align: M maps arcface_dst -> lmk (inverse sampling: for each crop pixel (x,y),
  // sample source at M @ (x, y, 1))
  const M = similarityTransform(
    ARCFACE_DST.map((p) => ({ x: p[0], y: p[1] })),
    kps.map((p) => ({ x: p[0], y: p[1] })),
  );
  const size = 112;
  // crop pixels use (pixel-127.5)/127.5; out-of-bounds fill = pixel 0 -> -1.0
  const area = size * size;
  const crop = new Float32Array(3 * area);
  crop.fill(-1.0);
  for (let c = 0; c < 3; c++) {
    const plane = c * area;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const sx = M[0] * x + M[1] * y + M[2];
        const sy = M[3] * x + M[4] * y + M[5];
        if (sx < 0 || sy < 0 || sx > w - 1 || sy > h - 1) continue;
        const x0 = Math.min(w - 1, Math.max(0, Math.floor(sx)));
        const x1 = Math.min(w - 1, x0 + 1);
        const y0 = Math.min(h - 1, Math.max(0, Math.floor(sy)));
        const y1 = Math.min(h - 1, y0 + 1);
        const fx = sx - x0;
        const fy = sy - y0;
        const p00 = rgba[(y0 * w + x0) * 4 + c];
        const p01 = rgba[(y0 * w + x1) * 4 + c];
        const p10 = rgba[(y1 * w + x0) * 4 + c];
        const p11 = rgba[(y1 * w + x1) * 4 + c];
        const top = p00 * (1 - fx) + p01 * fx;
        const bot = p10 * (1 - fx) + p11 * fx;
        const v = top * (1 - fy) + bot * fy;
        crop[plane + y * size + x] = (v - 127.5) / 127.5;
      }
    }
  }
  const recInput = recSession!.inputNames[0];
  const feed: Record<string, ort.Tensor> = {
    [recInput]: new ort.Tensor("float32", crop, [1, 3, size, size]),
  };
  const outputs = await recSession!.run(feed);
  const outName = recSession!.outputNames[0];
  const emb = outputs[outName].data as Float32Array;
  // L2-normalise
  let norm = 0;
  for (let i = 0; i < emb.length; i++) norm += emb[i] * emb[i];
  norm = Math.sqrt(norm) || 1;
  const out = new Float32Array(emb.length);
  for (let i = 0; i < emb.length; i++) out[i] = emb[i] / norm;
  return out;
}