export interface Env {
  HEDRA_API_KEY?: string;
  ELEVENLABS_API_KEY?: string;
  CORS_ORIGIN?: string;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const corsOrigin = env.CORS_ORIGIN || "*";
    const corsHeaders: Record<string, string> = {
      "Access-Control-Allow-Origin": corsOrigin,
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization, Accept, Origin",
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }

    if (request.method !== "POST") {
      return new Response("Method not allowed", { status: 405, headers: corsHeaders });
    }

    try {
      const contentType = request.headers.get("content-type") || "";
      const body = contentType.includes("application/json")
        ? ((await request.json().catch(() => ({}))) as any)
        : {};

      const {
        textPrompt,
        voiceId = "default",
        aspectRatio = "16:9",
        resolution = "720p",
        imageUrl,
        imageBase64,
        imageMimeType,
      } = body ?? {};

      if (!textPrompt || typeof textPrompt !== "string") {
        return new Response(
          JSON.stringify({ error: "Text prompt is required" }),
          { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }

      const { data: imageData, mimeType: imageMime } = await getImageFromRequest(
        request,
        { imageUrl, imageBase64, imageMimeType }
      );
      const audioData = await generateAudio(textPrompt, voiceId, env);

      if (!env.HEDRA_API_KEY) {
        return new Response(
          JSON.stringify({ error: "Missing HEDRA_API_KEY secret" }),
          { status: 500, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }

      const imageAssetId = await uploadAsset(
        imageData,
        "image",
        env.HEDRA_API_KEY,
        imageMime
      );
      const audioAssetId = await uploadAsset(audioData, "audio", env.HEDRA_API_KEY, "audio/mpeg");

      const videoJobId = await createVideoGeneration(
        {
          imageAssetId,
          audioAssetId,
          textPrompt,
          aspectRatio,
          resolution,
        },
        env.HEDRA_API_KEY
      );

      const videoUrl = await pollForCompletion(videoJobId, env.HEDRA_API_KEY);

      return new Response(
        JSON.stringify({ success: true, videoUrl, jobId: videoJobId }),
        { headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    } catch (error: any) {
      console.error("Error generating video:", error);
      return new Response(
        JSON.stringify({ error: "Failed to generate video", details: String(error?.message || error) }),
        { status: 500, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }
  },
};

// Generate or fetch a default image (server-side, no client CORS)
async function fetchDefaultImage(): Promise<{ data: ArrayBuffer; mimeType: string }> {
  const defaultImageUrl = "https://lumiere-a.akamaihd.net/v1/images/a_avatarpandorapedia_neytiri_16x9_1098_01_0e7d844a.jpeg";
  const response = await fetch(defaultImageUrl, { headers: { "User-Agent": "ef-soma-pointsy-worker" } });
  if (!response.ok) {
    throw new Error(`Failed to fetch placeholder image: ${response.status} ${response.statusText}`);
  }
  const mimeType = response.headers.get("content-type") || "image/jpeg";
  return { data: await response.arrayBuffer(), mimeType };
}

// Accept image via multipart/form-data (field: image), JSON imageUrl, or base64
async function getImageFromRequest(
  request: Request,
  options: { imageUrl?: string; imageBase64?: string; imageMimeType?: string }
): Promise<{ data: ArrayBuffer; mimeType: string }> {
  const contentType = request.headers.get("content-type") || "";

  // 1) Multipart form-data: file field named "image"
  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData();
    const file = form.get("image");
    if (file && file instanceof File) {
      const mimeType = file.type || "application/octet-stream";
      const data = await file.arrayBuffer();
      return { data, mimeType };
    }
  }

  // 2) JSON imageUrl: server-side fetch to bypass browser CORS
  if (options.imageUrl && typeof options.imageUrl === "string") {
    const url = options.imageUrl;
    const resp = await fetch(url, { headers: { "User-Agent": "ef-soma-pointsy-worker" } });
    if (!resp.ok) {
      throw new Error(`Failed to fetch imageUrl: ${resp.status} ${resp.statusText}`);
    }
    const mimeType = resp.headers.get("content-type") || options.imageMimeType || "application/octet-stream";
    const data = await resp.arrayBuffer();
    return { data, mimeType };
  }

  // 3) JSON base64 (optionally data URL)
  if (options.imageBase64 && typeof options.imageBase64 === "string") {
    const { bytes, mimeType } = decodeBase64ToBytes(options.imageBase64, options.imageMimeType);
    return { data: bytes.buffer as ArrayBuffer, mimeType };
  }

  // 4) Fallback to default image
  return await fetchDefaultImage();
}

function decodeBase64ToBytes(base64OrDataUrl: string, fallbackMime?: string): { bytes: Uint8Array; mimeType: string } {
  let base64 = base64OrDataUrl;
  let mimeType = fallbackMime || "application/octet-stream";
  const dataUrlMatch = base64OrDataUrl.match(/^data:(.*?);base64,(.*)$/);
  if (dataUrlMatch) {
    mimeType = dataUrlMatch[1] || mimeType;
    base64 = dataUrlMatch[2] || "";
  }
  const binaryString = atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return { bytes, mimeType };
}

// Generate audio using text-to-speech
async function generateAudio(text: string, voiceId: string, env: Env): Promise<ArrayBuffer> {
  if (env.ELEVENLABS_API_KEY) {
    const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`;
    const response = await fetch(url, {
      method: "POST",
      headers: {
        Accept: "audio/mpeg",
        "Content-Type": "application/json",
        "xi-api-key": env.ELEVENLABS_API_KEY,
      },
      body: JSON.stringify({
        text,
        model_id: "eleven_monolingual_v1",
        voice_settings: { stability: 0.5, similarity_boost: 0.5 },
      }),
    });
    if (!response.ok) {
      throw new Error(`TTS failed: ${response.status} ${response.statusText}`);
    }
    return await response.arrayBuffer();
  }

  throw new Error("No TTS service configured (missing ELEVENLABS_API_KEY)");
}

// Upload asset to Hedra
async function uploadAsset(
  data: ArrayBuffer,
  type: "image" | "audio",
  apiKey: string,
  mimeType?: string
): Promise<string> {
  const formData = new FormData();
  const resolvedMime = mimeType || (type === "image" ? "image/jpeg" : "audio/mpeg");
  const fileName = type === "image" ? "image" : "audio";
  const extension = resolvedMime.split("/")[1] || (type === "image" ? "jpg" : "mp3");
  const blob = new Blob([data], { type: resolvedMime });
  formData.append("file", blob, `${fileName}.${extension}`);

  const response = await fetch("https://api.hedra.com/v1/assets", {
    method: "POST",
    headers: { "X-API-Key": apiKey },
    body: formData,
  });

  if (!response.ok) {
    throw new Error(`Failed to upload ${type}: ${response.status} ${response.statusText}`);
  }

  const result = await response.json() as any;
  return result.asset_id as string;
}

// Create video generation job
async function createVideoGeneration(
  params: {
    imageAssetId: string;
    audioAssetId: string;
    textPrompt: string;
    aspectRatio: string;
    resolution: string;
  },
  apiKey: string
): Promise<string> {
  const { imageAssetId, audioAssetId, textPrompt, aspectRatio, resolution } = params;

  const response = await fetch("https://api.hedra.com/v1/generations", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-API-Key": apiKey },
    body: JSON.stringify({
      type: "video",
      model_id: "hedra-3",
      input: {
        image: { asset_id: imageAssetId },
        audio: { asset_id: audioAssetId },
        text_prompt: textPrompt,
        aspect_ratio: aspectRatio,
        resolution,
      },
    }),
  });

  if (!response.ok) {
    throw new Error(`Failed to create video generation: ${response.status} ${response.statusText}`);
  }

  const result = await response.json() as any;
  return result.job_id as string;
}

// Poll for video completion
async function pollForCompletion(jobId: string, apiKey: string, maxAttempts = 30): Promise<string> {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const response = await fetch(`https://api.hedra.com/v1/generations/${encodeURIComponent(jobId)}`, {
      headers: { "X-API-Key": apiKey },
    });

    if (!response.ok) {
      throw new Error(`Failed to check job status: ${response.status} ${response.statusText}`);
    }

    const result = await response.json() as any;

    if (result.status === "completed") {
      return result.video_url as string;
    }
    if (result.status === "failed") {
      throw new Error("Video generation failed");
    }

    await new Promise((resolve) => setTimeout(resolve, 10_000));
  }

  throw new Error("Video generation timed out");
}


