import { query, mutation } from "./_generated/server";
import { v } from "convex/values";

export const getQuestions = query({
  args: { storeId: v.string() },
  handler: async (ctx, args) => {
    const questions = await ctx.db
      .query("questions")
      .filter((q) => q.eq(q.field("storeId"), args.storeId))
      .order("desc")
      .collect();
    
    return questions.map(question => ({
      ...question,
      answerCount: question.answers.length,
      answers: question.answers.sort((a, b) => b.createdAt - a.createdAt), // Sort answers by newest first
    }));
  },
});

export const createQuestion = mutation({
  args: {
    text: v.string(),
    category: v.string(),
    storeId: v.string(),
    authorName: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const questionId = await ctx.db.insert("questions", {
      text: args.text,
      category: args.category,
      storeId: args.storeId,
      authorName: args.authorName,
      createdAt: Date.now(),
      answers: [],
    });
    return questionId;
  },
});

export const addAnswer = mutation({
  args: {
    questionId: v.id("questions"),
    text: v.string(),
    authorName: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const question = await ctx.db.get(args.questionId);
    if (!question) {
      throw new Error("Question not found");
    }

    const newAnswer = {
      text: args.text,
      authorName: args.authorName,
      createdAt: Date.now(),
    };

    await ctx.db.patch(args.questionId, {
      answers: [...question.answers, newAnswer],
    });
  },
});