import { mutation } from "./_generated/server";

export const seedData = mutation({
  args: {},
  handler: async (ctx) => {
    const storeId = "berkeley-bowl-west";
    
    // Seed some questions
    const questions = [
      {
        text: "Do you have organic produce from local farms?",
        category: "Produce",
        storeId,
        authorName: "Sarah M.",
        createdAt: Date.now() - 86400000 * 3, // 3 days ago
        answers: [
          {
            text: "Yes! We source from over 20 local organic farms in the Bay Area.",
            authorName: "Store Manager",
            createdAt: Date.now() - 86400000 * 2,
          }
        ],
      },
      {
        text: "What are your store hours during holidays?",
        category: "Store Info",
        storeId,
        authorName: "Mike R.",
        createdAt: Date.now() - 86400000 * 2,
        answers: [],
      },
      {
        text: "Do you carry gluten-free bread options?",
        category: "Bakery",
        storeId,
        createdAt: Date.now() - 86400000,
        answers: [
          {
            text: "We have a dedicated gluten-free section in our bakery with fresh bread daily!",
            authorName: "Bakery Staff",
            createdAt: Date.now() - 86400000 / 2,
          }
        ],
      }
    ];

    for (const question of questions) {
      await ctx.db.insert("questions", question);
    }

    // Seed some reviews
    const reviews = [
      {
        authorName: "Jennifer L.",
        rating: 5,
        text: "Amazing selection of organic produce! The staff is incredibly knowledgeable and helpful. Love shopping here for fresh ingredients.",
        storeId,
        createdAt: Date.now() - 86400000 * 5,
        helpful: 24,
        helpfulVotes: [],
      },
      {
        authorName: "David K.",
        rating: 4,
        text: "Great variety of international foods. Prices are reasonable for the quality. Can get crowded on weekends but worth it.",
        storeId,
        createdAt: Date.now() - 86400000 * 4,
        helpful: 18,
        helpfulVotes: [],
      },
      {
        authorName: "Lisa P.",
        rating: 5,
        text: "Best grocery store in Berkeley! Their cheese selection is outstanding and the prepared foods are delicious.",
        storeId,
        createdAt: Date.now() - 86400000 * 3,
        helpful: 31,
        helpfulVotes: [],
      }
    ];

    for (const review of reviews) {
      await ctx.db.insert("reviews", review);
    }

    return { message: "Seed data inserted successfully!" };
  },
});