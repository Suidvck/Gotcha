import {
  pgTable,
  serial,
  text,
  timestamp,
  jsonb,
  integer,
  real,
  varchar,
} from "drizzle-orm/pg-core";

/**
 * Facebook posts / photos pulled from the target Facebook Page.
 * (Mirror of the metadata stored alongside vectors in Qdrant.)
 */
export const fbPhotos = pgTable("fb_photos", {
  id: serial("id").primaryKey(),
  fbPhotoId: varchar("fb_photo_id", { length: 64 }).notNull().unique(),
  fbPostId: varchar("fb_post_id", { length: 64 }),
  pageId: varchar("page_id", { length: 64 }).notNull(),
  imageUrl: text("image_url").notNull(),
  postUrl: text("post_url").notNull(),
  caption: text("caption"),
  postedAt: timestamp("posted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/**
 * One row per detected face. In production the 512-d ArcFace vector lives in
 * Qdrant; here we also persist it (jsonb) so the Next.js "demo mode" can run
 * cosine search without a Python backend.
 */
export const faceEmbeddings = pgTable("face_embeddings", {
  id: serial("id").primaryKey(),
  photoId: integer("photo_id")
    .references(() => fbPhotos.id, { onDelete: "cascade" })
    .notNull(),
  faceIndex: integer("face_index").default(0).notNull(),
  bbox: jsonb("bbox").$type<[number, number, number, number]>(),
  model: varchar("model", { length: 32 }).notNull(), // "arcface" | "demo-v1"
  dims: integer("dims").notNull(),
  embedding: jsonb("embedding").$type<number[]>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const searchLogs = pgTable("search_logs", {
  id: serial("id").primaryKey(),
  engine: varchar("engine", { length: 32 }).notNull(),
  facesDetected: integer("faces_detected").notNull(),
  topScore: real("top_score"),
  resultCount: integer("result_count").notNull(),
  durationMs: integer("duration_ms").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export type FbPhoto = typeof fbPhotos.$inferSelect;
export type FaceEmbedding = typeof faceEmbeddings.$inferSelect;
