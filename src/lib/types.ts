export type FaceMatch = {
  photoId: string;
  imageUrl: string;
  postUrl: string;
  caption?: string | null;
  postedAt?: string | null;
  similarity: number; // 0..100 (mapped from cosine)
  bbox?: [number, number, number, number] | null;
  rawScore?: number | null; // ArcFace cosine similarity (0..1)
  isMatch?: boolean | null; // True if rawScore >= min_similarity threshold
};

export type SearchEngine = "insightface" | "demo" | "browser";

export type SearchFaceResponse = {
  ok: true;
  engine: SearchEngine;
  model?: string; // insightface model name (e.g. buffalo_l)
  facesDetected: number;
  durationMs: number;
  matches: FaceMatch[];
  threshold?: number; // ArcFace cosine threshold
};

export type SearchFaceError = {
  ok: false;
  error: string;
  offline?: boolean; // true when the backend is not reachable
};
