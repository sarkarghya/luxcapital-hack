import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

type QuestionGeneratorProps = {
  imageDataUrl: string | null
  sessionId: string | null
}

const FAST_VISION_MODEL = 'gpt-4o-mini'
const PROMPT_TEXT =
  "Create three open-ended questions based on the store and products shown in this receipt. Focus on asking about information that isn't readily available online or already provided in the receipt itself. Make sure each of the three questions ends with a question mark (?)"

export default function QuestionGenerator({ imageDataUrl, sessionId }: QuestionGeneratorProps) {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [questions, setQuestions] = useState<string[]>([])
  const [currentIndex, setCurrentIndex] = useState(0)
  const [answers, setAnswers] = useState<string[]>([])
  const [showSummary, setShowSummary] = useState(false)
  const [storeName, setStoreName] = useState<string>('')

  // Hedra ad generation state
  const [adStatus, setAdStatus] = useState<'idle' | 'generating' | 'ready' | 'error'>('idle')
  const [adError, setAdError] = useState<string | null>(null)
  const [adVideoUrl, setAdVideoUrl] = useState<string | null>(null)

  const apiKey = useMemo(() => import.meta.env.VITE_OPENAI_API_KEY as string | undefined, [])
  const elevenApiKey = useMemo(
    () => import.meta.env.VITE_ELEVENLABS_API_KEY as string | undefined,
    [],
  )
  const elevenVoiceId = useMemo(
    () => (import.meta.env.VITE_ELEVENLABS_VOICE_ID as string | undefined) || '21m00Tcm4TlvDq8ikWAM',
    [],
  )
  const groqApiKey = useMemo(
    () => import.meta.env.VITE_GROQ_API_KEY as string | undefined,
    [],
  )


  const audioRef = useRef<HTMLAudioElement | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const lastSpokenIndexRef = useRef<number | null>(null)
  const currentIndexRef = useRef<number>(0)

  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const mediaStreamRef = useRef<MediaStream | null>(null)
  const [isRecording, setIsRecording] = useState(false)
  const [liveTranscript, setLiveTranscript] = useState("")
  // Single-shot recording state/refs
  const recordedChunksRef = useRef<BlobPart[]>([])
  const groqRequestControllerRef = useRef<AbortController | null>(null)
  const recordingStopTimeoutRef = useRef<number | null>(null)
  const [hasSentGroqRequest, setHasSentGroqRequest] = useState(false)

  const extractQuestions = useCallback((text: string): string[] => {
    const matches = text.match(/[^?]+\?/g) || []
    const cleaned = matches.map((m) => m.trim()).filter((m) => m.length > 0)
    return cleaned.slice(0, 3)
  }, [])

  const handleGenerate = useCallback(async () => {
    if (!imageDataUrl) return
    if (!sessionId) {
      setError('Missing session. Please retake or upload an image to start a new session.')
      return
    }
    if (!apiKey) {
      setError('Missing OpenAI API key. Define VITE_OPENAI_API_KEY in your environment.')
      return
    }
    setError(null)
    setLoading(true)
    setQuestions([])
    setShowSummary(false)
    // Reset last spoken index for a new question set
    lastSpokenIndexRef.current = null
    try {
      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: FAST_VISION_MODEL,
          max_tokens: 120,
          temperature: 0.2,
          messages: [
            {
              role: 'user',
              content: [
                { type: 'text', text: PROMPT_TEXT },
                { type: 'image_url', image_url: { url: imageDataUrl } },
              ],
            },
          ],
        }),
      })

      if (!response.ok) {
        const errText = await response.text()
        throw new Error(errText || `Request failed with status ${response.status}`)
      }
      const data: {
        choices: Array<{
          message: { content: string }
        }>
      } = await response.json()
      const content = data.choices?.[0]?.message?.content || ''
      const qs = extractQuestions(content)
      setQuestions(qs)
      setAnswers(new Array(qs.length).fill(''))
      setCurrentIndex(0)
      if (qs.length > 0) {
        // eslint-disable-next-line no-console
        console.log('Generated Questions:', qs)
      }
      // (no backend write; Convex removed)
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Unknown error'
      setError(message)
    } finally {
      setLoading(false)
    }
  }, [apiKey, extractQuestions, imageDataUrl, sessionId])

  // Auto-generate as soon as an image is available
  useEffect(() => {
    if (imageDataUrl) {
      void handleGenerate()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageDataUrl])

  const handleAnswerChange = useCallback((value: string) => {
    setAnswers((prev) => {
      const next = [...prev]
      next[currentIndex] = value
      return next
    })
  }, [currentIndex])

  const handleNext = useCallback(() => {
    // Stop recording for the current question and persist transcript
    try {
      if (isRecording) {
        mediaRecorderRef.current?.stop()
      }
      if (liveTranscript.trim().length > 0) {
        setAnswers((prev) => {
          const next = [...prev]
          next[currentIndex] = liveTranscript.trim()
          return next
        })
      }
    } catch {}
    setIsRecording(false)
    setLiveTranscript("")

    if (currentIndex >= questions.length - 1) {
      setShowSummary(true)
      return
    }
    setCurrentIndex((idx) => Math.min(idx + 1, Math.max(0, questions.length - 1)))
  }, [currentIndex, questions.length])

  const startRecording = useCallback(async () => {
    try {
      // Reset any prior state for the current card
      setLiveTranscript("")
      setIsRecording(false)
      setHasSentGroqRequest(false)
      recordedChunksRef.current = []
      if (recordingStopTimeoutRef.current) {
        window.clearTimeout(recordingStopTimeoutRef.current)
        recordingStopTimeoutRef.current = null
      }

      // Acquire mic
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      mediaStreamRef.current = stream

      // Pick a preferred mime type
      const preferredTypes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
      ]
      let mimeType = ''
      for (const t of preferredTypes) {
        if (typeof MediaRecorder !== 'undefined') {
          const MR: any = MediaRecorder as unknown as any
          if (typeof MR.isTypeSupported === 'function' && MR.isTypeSupported(t)) {
            mimeType = t
            break
          }
        }
      }
      const mr = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
      mediaRecorderRef.current = mr

      mr.ondataavailable = (ev: BlobEvent) => {
        const blob = ev.data
        if (blob && blob.size > 0) {
          recordedChunksRef.current.push(blob)
        }
      }

      mr.onstart = () => {
        setIsRecording(true)
        // Stop after 10 seconds total
        recordingStopTimeoutRef.current = window.setTimeout(() => {
          try { mr.stop() } catch {}
        }, 10000)
      }

      mr.onstop = async () => {
        setIsRecording(false)
        try {
          mediaStreamRef.current?.getTracks().forEach((t) => t.stop())
        } catch {}

        const finalBlob = new Blob(recordedChunksRef.current, { type: mimeType || 'application/octet-stream' })
        recordedChunksRef.current = []
        if (!finalBlob || finalBlob.size === 0) return

        if (!groqApiKey) {
          // eslint-disable-next-line no-console
          console.warn('Missing Groq API key (VITE_GROQ_API_KEY). Skipping transcription.')
          return
        }

        const form = new FormData()
        const ct = finalBlob.type || 'application/octet-stream'
        const filename = ct.includes('webm') ? 'audio.webm' : ct.includes('wav') ? 'audio.wav' : ct.includes('mpeg') || ct.includes('mp3') ? 'audio.mp3' : 'audio.bin'
        form.append('file', finalBlob, filename)
        form.append('model', 'whisper-large-v3-turbo')

        const controller = new AbortController()
        groqRequestControllerRef.current = controller
        setHasSentGroqRequest(true)

        try {
          const resp = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
            method: 'POST',
            signal: controller.signal,
            headers: { Authorization: `Bearer ${groqApiKey}` },
            body: form,
          })
          if (!resp.ok) {
            // eslint-disable-next-line no-console
            console.warn('Groq transcribe failed', resp.status, await resp.text())
            return
          }
          const data: { text?: string } = await resp.json()
          const text = (data.text || '').trim()
          if (text.length === 0) return

          setLiveTranscript(text)
          const idx = currentIndexRef.current
          setAnswers((prevAns) => {
            const next = [...prevAns]
            next[idx] = text
            return next
          })
        } catch (err) {
          // eslint-disable-next-line no-console
          console.warn('Transcription request error', err)
        } finally {
          groqRequestControllerRef.current = null
        }
      }

      // Start recording; we will stop it after 10 seconds
      mr.start()
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('Mic/recording error', err)
      setError('Microphone access is required to record your answer.')
    }
  }, [groqApiKey])

  const handleRetryRecording = useCallback(() => {
    try {
      if (groqRequestControllerRef.current) {
        groqRequestControllerRef.current.abort()
        groqRequestControllerRef.current = null
      }
      if (isRecording) {
        mediaRecorderRef.current?.stop()
      }
    } catch {}
    setLiveTranscript("")
    setAnswers((prev) => {
      const next = [...prev]
      next[currentIndex] = ''
      return next
    })
    setHasSentGroqRequest(false)
    void startRecording()
  }, [currentIndex, isRecording, startRecording])

  const speakWithElevenLabs = useCallback(
    async (text: string) => {
      if (!elevenApiKey) return

      try {
        // Stop any previous playback and request
        if (abortRef.current) abortRef.current.abort()
        const controller = new AbortController()
        abortRef.current = controller

        if (audioRef.current) {
          try {
            audioRef.current.pause()
          } catch {}
          try {
            if (audioRef.current.src) URL.revokeObjectURL(audioRef.current.src)
          } catch {}
          audioRef.current = null
        }

        const resp = await fetch(
          `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(elevenVoiceId)}`,
          {
            method: 'POST',
            signal: controller.signal,
            headers: {
              'xi-api-key': elevenApiKey,
              'Content-Type': 'application/json',
              Accept: 'audio/mpeg',
            },
            body: JSON.stringify({
              text,
              model_id: 'eleven_monolingual_v1',
              voice_settings: { stability: 0.5, similarity_boost: 0.7 },
            }),
          },
        )

        if (!resp.ok) {
          // eslint-disable-next-line no-console
          console.warn('ElevenLabs TTS failed', resp.status, await resp.text())
          return
        }
        const arrayBuffer = await resp.arrayBuffer()
        const blob = new Blob([arrayBuffer], { type: 'audio/mpeg' })
        const audio = new Audio()
        audio.src = URL.createObjectURL(blob)
        audioRef.current = audio
        try {
          await audio.play()
          // Start mic capture after TTS finishes playing
          audio.addEventListener('ended', () => {
            void startRecording()
          }, { once: true })
        } catch (err) {
          // eslint-disable-next-line no-console
          console.warn('Autoplay blocked or playback error', err)
          // If playback fails, fall back to starting recording immediately
          void startRecording()
        }
      } catch (e) {
        // eslint-disable-next-line no-console
        console.warn('ElevenLabs TTS error', e)
      }
    },
    [elevenApiKey, elevenVoiceId],
  )

  // Speak when the first card appears and on each subsequent card change
  useEffect(() => {
    if (loading) return
    if (!questions.length) return
    const idx = currentIndex
    const text = questions[idx]
    if (!text) return
    if (lastSpokenIndexRef.current === idx) return
    lastSpokenIndexRef.current = idx
    void speakWithElevenLabs(text)
  }, [loading, questions, currentIndex, speakWithElevenLabs])

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      try {
        if (abortRef.current) abortRef.current.abort()
      } catch {}
      try {
        if (audioRef.current) {
          audioRef.current.pause()
          if (audioRef.current.src) URL.revokeObjectURL(audioRef.current.src)
        }
      } catch {}
      try {
        mediaRecorderRef.current?.stop()
      } catch {}
      try {
        mediaStreamRef.current?.getTracks().forEach((t) => t.stop())
      } catch {}
      try {
        if (groqRequestControllerRef.current) groqRequestControllerRef.current.abort()
      } catch {}
      if (recordingStopTimeoutRef.current) {
        clearTimeout(recordingStopTimeoutRef.current)
        recordingStopTimeoutRef.current = null
      }
    }
  }, [])

  // Keep a ref of the active index so chunk handlers apply to the right answer
  useEffect(() => {
    currentIndexRef.current = currentIndex
  }, [currentIndex])

  // Extract a best-effort store name from the receipt image using the vision model
  useEffect(() => {
    const run = async () => {
      if (!imageDataUrl || !apiKey) return
      try {
        const resp = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({
            model: FAST_VISION_MODEL,
            max_tokens: 30,
            temperature: 0,
            messages: [
              {
                role: 'user',
                content: [
                  { type: 'text', text: 'Extract ONLY the store name from this receipt image. Respond with just the store name and nothing else.' },
                  { type: 'image_url', image_url: { url: imageDataUrl } },
                ],
              },
            ],
          }),
        })
        if (!resp.ok) return
        const data: { choices?: Array<{ message?: { content?: string } }> } = await resp.json()
        const name = (data.choices?.[0]?.message?.content || '').trim()
        if (name) setStoreName(name)
      } catch {}
    }
    void run()
  }, [apiKey, imageDataUrl])

  // Compose a short advertising script based on store + answers
  const buildAdScript = useCallback(() => {
    const nonEmpty = answers.map((a) => a.trim()).filter(Boolean)
    const shortAnswers = nonEmpty.slice(0, 3)
    const bullets = shortAnswers.map((a, i) => `${i + 1}. ${a}`).join(' ')
    const store = storeName || 'your favorite store'
    return (
      `Hey ${store} shopper! Based on your recent visit, here are highlights: ${bullets}. ` +
      `Discover more great picks at ${store}. Tap to learn more!`
    )
  }, [answers, storeName])

  // Hedra video generation using the Cloudflare Worker proxy
  const generateHedraAd = useCallback(async () => {
    const proxyBase = (import.meta.env.VITE_HEDRA_PROXY_BASE_URL as string | undefined)?.replace(/\/$/, '')
    
    if (!proxyBase) {
      setAdError('Missing Hedra proxy configuration. Define VITE_HEDRA_PROXY_BASE_URL in your environment.')
      setAdStatus('error')
      return
    }

    setAdError(null)
    setAdStatus('generating')
    setAdVideoUrl(null)

    const script = buildAdScript()
    
    // eslint-disable-next-line no-console
    console.log('Generating video with script:', script)
    // eslint-disable-next-line no-console
    console.log('Using proxy URL:', proxyBase)

    try {
      // Call the Cloudflare Worker proxy endpoint
      const response = await fetch(proxyBase, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          textPrompt: script,
          voiceId: elevenVoiceId || 'default',
          aspectRatio: '9:16',
          resolution: '540p',
        }),
      })

      // eslint-disable-next-line no-console
      console.log('Hedra proxy response status:', response.status)

      if (!response.ok) {
        const errorText = await response.text()
        // eslint-disable-next-line no-console
        console.error('Hedra proxy error:', errorText)
        throw new Error(`Hedra proxy failed: ${response.status} ${errorText}`)
      }

      const result: { success?: boolean; videoUrl?: string; error?: string; details?: string } = await response.json()
      // eslint-disable-next-line no-console
      console.log('Hedra proxy result:', result)
      
      if (!result.success || !result.videoUrl) {
        throw new Error(result.error || result.details || 'Failed to generate video')
      }

      setAdVideoUrl(result.videoUrl)
      setAdStatus('ready')
      // eslint-disable-next-line no-console
      console.log('Video generation completed successfully:', result.videoUrl)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown Hedra error'
      // eslint-disable-next-line no-console
      console.error('Video generation error:', err)
      setAdStatus('error')
      setAdError(msg)
    }
  }, [buildAdScript, elevenVoiceId])

  // Trigger ad generation once user reaches the summary
  useEffect(() => {
    if (showSummary && adStatus === 'idle' && answers.length > 0) {
      void generateHedraAd()
    }
  }, [showSummary, adStatus, answers.length, generateHedraAd])

  if (!imageDataUrl) return null

  return (
    <div className="question-flow">
      {error && <div className="error" style={{ marginTop: 8 }}>{error}</div>}
      {loading && <div className="loading">Generating questions…</div>}

      {!loading && questions.length > 0 && !showSummary && (
        <div className="card">
          <div className="q-index">Question {currentIndex + 1} of {questions.length}</div>
          <div className="q-text">{questions[currentIndex]}</div>
          <textarea
            className="answer"
            placeholder="Type your answer"
            value={isRecording ? (liveTranscript || '') : (answers[currentIndex] || '')}
            onChange={(e) => handleAnswerChange(e.target.value)}
            rows={4}
          />
          <div className="actions">
            {isRecording && <div className="mic-indicator" title="Recording">● Recording…</div>}
            {hasSentGroqRequest && (
              <>
                <button className="secondary" onClick={handleRetryRecording}>Retry</button>
                <button className="primary" onClick={handleNext}>
                  {currentIndex >= questions.length - 1 ? 'Done' : 'Next'}
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {!loading && questions.length > 0 && showSummary && (
        <div className="summary">
          <div className="summary-title">Review your responses</div>
          <ul className="summary-list">
            {questions.map((q, idx) => (
              <li key={idx} className="summary-item">
                <div className="summary-q">Q{idx + 1}: {q}</div>
                <div className="summary-a">A: {answers[idx] || '(no answer)'}
                </div>
              </li>
            ))}
          </ul>
          {storeName && (
            <div className="summary-store">Store: {storeName}</div>
          )}

          <div className="ad-section">
            <div className="ad-title">Your personalized ad</div>
            {adStatus === 'generating' && (
              <div className="ad-loading">
                <div>🎬 Generating your personalized video ad...</div>
                <div style={{ fontSize: '14px', marginTop: '8px', color: '#cbd5e1' }}>
                  This process involves creating an avatar, generating speech, and producing the video. 
                  It typically takes 30-60 seconds.
                </div>
              </div>
            )}
            {adStatus === 'error' && (
              <div className="ad-error">
                <div>❌ Video generation failed</div>
                <div style={{ fontSize: '14px', marginTop: '4px' }}>
                  {adError || 'Failed to generate ad.'}
                </div>
                <button 
                  className="retry-btn"
                  onClick={() => {
                    setAdStatus('idle')
                    void generateHedraAd()
                  }}
                  style={{ marginTop: '8px' }}
                >
                  Try Again
                </button>
              </div>
            )}
            {adStatus === 'ready' && adVideoUrl && (
              <div className="ad-player">
                <div style={{ marginBottom: '8px', color: '#22c55e', fontSize: '14px' }}>
                  ✅ Video generated successfully!
                </div>
                <video
                  key={adVideoUrl}
                  className="ad-video"
                  src={adVideoUrl}
                  controls
                  playsInline
                />
              </div>
            )}
          </div>
        </div>
      )}

      <style>{`
        .card {
          display: flex;
          flex-direction: column;
          gap: 10px;
          background: #1f2937;
          color: white;
          border-radius: 12px;
          padding: 16px;
        }
        .q-index { font-size: 12px; color: #cbd5e1; }
        .q-text { font-size: 16px; line-height: 1.4; }
        .answer {
          width: 100%;
          background: #0f172a;
          color: white;
          border: 1px solid #334155;
          border-radius: 8px;
          padding: 10px;
          resize: vertical;
        }
        .actions { display: flex; justify-content: flex-end; }
        .actions .mic-indicator {
          margin-right: auto;
          color: #22c55e;
          font-weight: 600;
        }
        button.secondary {
          appearance: none;
          border: 1px solid #334155;
          padding: 10px 14px;
          border-radius: 10px;
          font-size: 16px;
          background: #0f172a;
          color: #e5e7eb;
          margin-right: 8px;
        }
        button.primary {
          appearance: none;
          border: none;
          padding: 10px 14px;
          border-radius: 10px;
          font-size: 16px;
          background: #4f46e5;
          color: white;
        }
        .summary {
          display: flex;
          flex-direction: column;
          gap: 12px;
          background: #111827;
          color: white;
          border-radius: 12px;
          padding: 16px;
        }
        .summary-title { font-size: 18px; font-weight: 600; }
        .summary-list { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 10px; }
        .summary-item { background: #1f2937; border: 1px solid #374151; border-radius: 10px; padding: 12px; }
        .summary-q { font-weight: 600; margin-bottom: 6px; color: #e5e7eb; }
        .summary-a { color: #d1d5db; white-space: pre-wrap; }
        .summary-store { margin-top: 4px; color: #93c5fd; font-size: 14px; }
        .ad-section { margin-top: 12px; display: flex; flex-direction: column; gap: 8px; }
        .ad-title { font-size: 16px; font-weight: 600; }
        .ad-loading { color: #fbbf24; }
        .ad-error { color: #fca5a5; }
        .ad-player { display: flex; justify-content: center; }
        .ad-video { width: 100%; max-width: 360px; aspect-ratio: 9 / 16; background: black; border-radius: 10px; }
        .retry-btn {
          appearance: none;
          border: 1px solid #ef4444;
          padding: 8px 12px;
          border-radius: 6px;
          font-size: 14px;
          background: transparent;
          color: #ef4444;
          cursor: pointer;
        }
        .retry-btn:hover {
          background: #ef4444;
          color: white;
        }
      `}</style>
    </div>
  )
}