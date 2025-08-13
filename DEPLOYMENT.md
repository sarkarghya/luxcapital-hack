# Deployment Guide

This guide will help you deploy and configure the video generation feature for the receipt question generator app.

## Prerequisites

1. **Cloudflare Account** - For deploying the worker
2. **Hedra API Key** - From hedra.com for video generation
3. **ElevenLabs API Key** - From elevenlabs.io for text-to-speech
4. **OpenAI API Key** - For question generation
5. **Groq API Key** - For speech-to-text transcription

## Step 1: Deploy the Cloudflare Worker

1. Navigate to the worker directory:
```bash
cd worker
```

2. Install dependencies:
```bash
npm install
```

3. Set up your API keys as secrets:
```bash
wrangler secret put HEDRA_API_KEY
# Enter your Hedra API key when prompted

wrangler secret put ELEVENLABS_API_KEY
# Enter your ElevenLabs API key when prompted
```

4. Deploy the worker:
```bash
npm run deploy
```

5. Note the worker URL from the deployment output (e.g., `https://ef-soma-pointsy-hedra-proxy.your-subdomain.workers.dev`)

## Step 2: Configure the Frontend

1. Create a `.env` file in the root directory:
```bash
cp env.example .env
```

2. Fill in your environment variables:
```env
VITE_OPENAI_API_KEY=sk-your-openai-api-key
VITE_GROQ_API_KEY=gsk_your-groq-api-key
VITE_ELEVENLABS_API_KEY=your-elevenlabs-api-key
VITE_ELEVENLABS_VOICE_ID=21m00Tcm4TlvDq8ikWAM
VITE_HEDRA_PROXY_BASE_URL=https://your-worker-url.workers.dev
```

## Step 3: Test the Application

1. Start the development server:
```bash
npm run dev
```

2. Upload or capture a receipt image
3. Answer the generated questions
4. Wait for the video generation to complete

## Troubleshooting

### Video Generation Issues

1. **Check Console Logs**: Open browser dev tools and check the console for detailed error messages
2. **Verify Worker Deployment**: Ensure the worker is deployed and accessible
3. **Check API Keys**: Verify all API keys are correctly set
4. **CORS Issues**: Ensure the worker CORS_ORIGIN matches your frontend URL

### Common Error Messages

- **"Missing Hedra proxy configuration"**: Set `VITE_HEDRA_PROXY_BASE_URL` in your `.env` file
- **"Failed to generate video"**: Check that your Hedra API key is valid and has sufficient credits
- **"TTS failed"**: Verify your ElevenLabs API key and voice ID

### Development vs Production

For production deployment:
1. Update `CORS_ORIGIN` in `worker/wrangler.toml` to your production domain
2. Use production URLs in your frontend environment variables
3. Consider rate limiting and error handling for production use

## Video Generation Flow

1. User completes all questions
2. App generates a personalized script based on answers and store name
3. Worker creates avatar image (placeholder)
4. Worker generates audio using ElevenLabs TTS
5. Worker uploads assets to Hedra
6. Worker creates video generation job
7. Worker polls for completion (up to 5 minutes)
8. Video URL is returned to frontend for display

## API Costs

- **Hedra**: ~$0.05-0.10 per video (check current pricing)
- **ElevenLabs**: ~$0.001-0.003 per character of speech
- **OpenAI**: ~$0.001 per request for question/store extraction
- **Groq**: ~$0.0001 per minute of audio transcription
