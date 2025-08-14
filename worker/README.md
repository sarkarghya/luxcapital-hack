# Hedra Video Generation Worker

This Cloudflare Worker serves as a proxy for generating videos using the Hedra API, along with ElevenLabs for text-to-speech.

## Setup

1. Install dependencies:
```bash
npm install
```

2. Set up your API keys as secrets:
```bash
wrangler secret put HEDRA_API_KEY
wrangler secret put MODAL_TTS_URL
```

3. Deploy the worker:
```bash
npm run deploy
# or
./deploy.sh
```

4. Update your frontend environment with the worker URL:
```
VITE_HEDRA_PROXY_BASE_URL=https://your-worker-url.workers.dev
```

## Configuration

- **CORS_ORIGIN**: Set in `wrangler.toml` (defaults to localhost for development)
- **HEDRA_API_KEY**: Your Hedra API key (set as secret)
- **MODAL_TTS_URL**: Your Modal TTS endpoint URL (set as secret)

## API

The worker accepts POST requests with:
```json
{
  "textPrompt": "Text to generate video from",
  "voiceId": "unused-but-kept-for-compatibility",
  "aspectRatio": "9:16",
  "resolution": "540p"
}
```

Returns:
```json
{
  "success": true,
  "videoUrl": "https://generated-video-url",
  "jobId": "hedra-job-id"
}
```
