import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  questions: defineTable({
    text: v.string(),
    category: v.string(),
    storeId: v.string(),
    authorName: v.optional(v.string()),
    createdAt: v.number(),
    answers: v.array(v.object({
      text: v.string(),
      authorName: v.optional(v.string()),
      createdAt: v.number(),
    })),
  }),

  reviews: defineTable({
    authorName: v.string(),
    rating: v.number(),
    text: v.string(),
    storeId: v.string(),
    createdAt: v.number(),
    helpful: v.number(),
    helpfulVotes: v.array(v.string()), // Track who voted helpful
  }),

  receipts: defineTable({
    sessionId: v.string(),
    imageUrl: v.optional(v.string()),
    ocrText: v.optional(v.string()),
    storeName: v.optional(v.string()),
    status: v.string(), // 'uploading', 'processing', 'completed', 'failed'
    createdAt: v.number(),
    updatedAt: v.number(),
    errorMessage: v.optional(v.string()),
    retryCount: v.number(),
  }),
});