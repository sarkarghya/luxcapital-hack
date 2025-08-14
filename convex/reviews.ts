import { query, mutation } from "./_generated/server";
import { v } from "convex/values";

export const getReviews = query({
  args: { storeId: v.string() },
  handler: async (ctx, args) => {
    const reviews = await ctx.db
      .query("reviews")
      .filter((q) => q.eq(q.field("storeId"), args.storeId))
      .order("desc")
      .collect();
    
    return reviews;
  },
});

export const createReview = mutation({
  args: {
    authorName: v.string(),
    rating: v.number(),
    text: v.string(),
    storeId: v.string(),
  },
  handler: async (ctx, args) => {
    if (args.rating < 1 || args.rating > 5) {
      throw new Error("Rating must be between 1 and 5");
    }

    const reviewId = await ctx.db.insert("reviews", {
      authorName: args.authorName,
      rating: args.rating,
      text: args.text,
      storeId: args.storeId,
      createdAt: Date.now(),
      helpful: 0,
      helpfulVotes: [],
    });
    return reviewId;
  },
});

export const markHelpful = mutation({
  args: {
    reviewId: v.id("reviews"),
    userId: v.string(),
  },
  handler: async (ctx, args) => {
    const review = await ctx.db.get(args.reviewId);
    if (!review) {
      throw new Error("Review not found");
    }

    // Check if user already voted
    if (review.helpfulVotes.includes(args.userId)) {
      return; // Already voted
    }

    await ctx.db.patch(args.reviewId, {
      helpful: review.helpful + 1,
      helpfulVotes: [...review.helpfulVotes, args.userId],
    });
  },
});