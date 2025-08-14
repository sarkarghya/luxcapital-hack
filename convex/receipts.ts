import { mutation, query } from "./_generated/server";
import { v } from "convex/values";

// Create a new receipt record
export const createReceipt = mutation({
  args: {
    sessionId: v.string(),
    imageUrl: v.optional(v.string()),
    status: v.string(),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    
    const receiptId = await ctx.db.insert("receipts", {
      sessionId: args.sessionId,
      imageUrl: args.imageUrl,
      status: args.status,
      createdAt: now,
      updatedAt: now,
      retryCount: 0,
    });
    
    return receiptId;
  },
});

// Update receipt with OCR results
export const updateReceiptOCR = mutation({
  args: {
    receiptId: v.id("receipts"),
    ocrText: v.string(),
    storeName: v.optional(v.string()),
    status: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const updateData: any = {
      ocrText: args.ocrText,
      updatedAt: Date.now(),
    };
    
    if (args.storeName !== undefined) {
      updateData.storeName = args.storeName;
    }
    
    if (args.status !== undefined) {
      updateData.status = args.status;
    }
    
    await ctx.db.patch(args.receiptId, updateData);
    
    return args.receiptId;
  },
});

// Update receipt status and error information
export const updateReceiptStatus = mutation({
  args: {
    receiptId: v.id("receipts"),
    status: v.string(),
    errorMessage: v.optional(v.string()),
    incrementRetryCount: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const receipt = await ctx.db.get(args.receiptId);
    if (!receipt) {
      throw new Error("Receipt not found");
    }
    
    const updateData: any = {
      status: args.status,
      updatedAt: Date.now(),
    };
    
    if (args.errorMessage !== undefined) {
      updateData.errorMessage = args.errorMessage;
    }
    
    if (args.incrementRetryCount) {
      updateData.retryCount = receipt.retryCount + 1;
    }
    
    await ctx.db.patch(args.receiptId, updateData);
    
    return args.receiptId;
  },
});

// Update receipt with image URL after upload
export const updateReceiptImageUrl = mutation({
  args: {
    receiptId: v.id("receipts"),
    imageUrl: v.string(),
    status: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const updateData: any = {
      imageUrl: args.imageUrl,
      updatedAt: Date.now(),
    };
    
    if (args.status !== undefined) {
      updateData.status = args.status;
    }
    
    await ctx.db.patch(args.receiptId, updateData);
    
    return args.receiptId;
  },
});

// Retrieve receipt by session ID
export const getReceiptBySessionId = query({
  args: {
    sessionId: v.string(),
  },
  handler: async (ctx, args) => {
    const receipt = await ctx.db
      .query("receipts")
      .filter((q) => q.eq(q.field("sessionId"), args.sessionId))
      .first();
    
    return receipt;
  },
});

// Retrieve receipt by ID
export const getReceiptById = query({
  args: {
    receiptId: v.id("receipts"),
  },
  handler: async (ctx, args) => {
    const receipt = await ctx.db.get(args.receiptId);
    return receipt;
  },
});

// Get all receipts (for debugging/admin purposes)
export const getAllReceipts = query({
  args: {},
  handler: async (ctx) => {
    const receipts = await ctx.db.query("receipts").collect();
    return receipts;
  },
});