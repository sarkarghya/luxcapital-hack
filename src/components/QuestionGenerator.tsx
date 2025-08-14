import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useMutation } from "convex/react"
import { api } from "../../convex/_generated/api"
import type { Id } from "../../convex/_generated/dataModel"

type QuestionGeneratorProps = {
  imageDataUrl: string | null
  sessionId: string | null
}

const DEEPSEEK_MODEL = 'deepseek-chat'
const PROMPT_TEXT =
  "Create three open-ended questions based on the store and products shown in this receipt. Focus on asking about information that isn't readily available online or already provided in the receipt itself. These questions are to a customer and they are being asked about the business on the reciept. Make sure each of the three questions ends with a question mark (?)"

export default function QuestionGenerator({ imageDataUrl, sessionId }: QuestionGeneratorProps) {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [questions, setQuestions] = useState<string[]>([])
  const [currentIndex, setCurrentIndex] = useState(0)
  const [answers, setAnswers] = useState<string[]>([])
  const [showSummary, setShowSummary] = useState(false)
  const [existingQuestionId, setExistingQuestionId] = useState<Id<"questions"> | null>(null)
  const [hasGenerated, setHasGenerated] = useState(false)

  // Convex hooks
  const storeId = "berkeley-bowl-west"
  const existingQuestions = useQuery(api.questions.getQuestions, { storeId })
  const addAnswer = useMutation(api.questions.addAnswer)

  // Debug existing questions
  useEffect(() => {
    console.log('Existing questions query result:', {
      length: existingQuestions?.length,
      isUndefined: existingQuestions === undefined,
      questions: existingQuestions
    })
  }, [existingQuestions])

  const deepseekApiKey = useMemo(() => import.meta.env.VITE_DEEPSEEK_API_KEY as string | undefined, [])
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
    const cleaned = matches.map((m) => {
      const trimmed = m.trim()
      // If there's a period in the match, only use the text after the last period
      const periodIndex = trimmed.lastIndexOf('.')
      const afterPeriod = periodIndex !== -1 ? trimmed.substring(periodIndex + 1).trim() : trimmed
      // Remove quotes, forward slashes, and backslashes
      return afterPeriod.replace(/["/\\*]/g, '')
    }).filter((m) => m.length > 0)
    return cleaned.slice(0, 3)
  }, [])

  const handleGenerate = useCallback(async () => {
    if (!imageDataUrl) return
    if (!sessionId) {
      setError('Missing session. Please retake or upload an image to start a new session.')
      return
    }
    if (!deepseekApiKey) {
      setError('Missing DeepSeek API key. Define VITE_DEEPSEEK_API_KEY in your environment.')
      return
    }
    setError(null)
    setLoading(true)
    setQuestions([])
    setShowSummary(false)
    setExistingQuestionId(null)
    // Reset last spoken index for a new question set
    lastSpokenIndexRef.current = null

    try {
      // Step 1: Call OCR endpoint to extract text from image
      const ocrResponse = await fetch('https://sarkarghya--doc-ocr-jobs-ocr-endpoint-dev.modal.run', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          image: imageDataUrl.startsWith('data:') ? imageDataUrl.split(',')[1] : imageDataUrl
        }),
      })

      if (!ocrResponse.ok) {
        const errText = await ocrResponse.text()
        throw new Error(`OCR failed: ${errText || `Status ${ocrResponse.status}`}`)
      }

      const ocrData = await ocrResponse.json()
      // eslint-disable-next-line no-console
      console.log('OCR Response:', ocrData)

      const extractedText = ocrData.text || ocrData.extracted_text || ocrData.result || ''

      if (!extractedText.trim()) {
        throw new Error(`No text could be extracted from the receipt image. OCR response: ${JSON.stringify(ocrData)}`)
      }

      // Step 2: Call DeepSeek with the extracted text
      const deepseekResponse = await fetch('https://api.deepseek.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${deepseekApiKey}`,
        },
        body: JSON.stringify({
          model: DEEPSEEK_MODEL,
          max_tokens: 120,
          temperature: 0.2,
          messages: [
            {
              role: 'user',
              content: `${PROMPT_TEXT}\n\nReceipt text:\n${extractedText}`,
            },
          ],
        }),
      })

      if (!deepseekResponse.ok) {
        const errText = await deepseekResponse.text()
        throw new Error(`DeepSeek API failed: ${errText || `Status ${deepseekResponse.status}`}`)
      }

      const data: {
        choices: Array<{
          message: { content: string }
        }>
      } = await deepseekResponse.json()
      const content = data.choices?.[0]?.message?.content || ''
      const generatedQuestions = extractQuestions(content)

      // Add an existing question from the database if available
      let finalQuestions = [...generatedQuestions]
      let selectedExistingQuestionId: Id<"questions"> | null = null

      console.log('handleGenerate - existingQuestions:', {
        length: existingQuestions?.length,
        questions: existingQuestions
      })

      if (existingQuestions && Array.isArray(existingQuestions) && existingQuestions.length > 0) {
        // Pick a random existing question
        const randomIndex = Math.floor(Math.random() * existingQuestions.length)
        const existingQuestion = existingQuestions[randomIndex]
        finalQuestions.push(existingQuestion.text)
        selectedExistingQuestionId = existingQuestion._id
        // eslint-disable-next-line no-console
        console.log('✅ Added existing question:', existingQuestion.text, 'ID:', existingQuestion._id)
      } else {
        console.log('❌ No existing questions available:', existingQuestions)
      }

      setQuestions(finalQuestions)
      setExistingQuestionId(selectedExistingQuestionId)
      setAnswers(new Array(finalQuestions.length).fill(''))
      setCurrentIndex(0)
      if (finalQuestions.length > 0) {
        // eslint-disable-next-line no-console
        console.log('Generated Questions:', generatedQuestions)
        // eslint-disable-next-line no-console
        console.log('Total Questions (including existing):', finalQuestions)
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Unknown error'
      setError(message)
    } finally {
      setLoading(false)
    }
  }, [deepseekApiKey, extractQuestions, imageDataUrl, sessionId, existingQuestions])

  // Reset generation flag when image changes
  useEffect(() => {
    setHasGenerated(false)
  }, [imageDataUrl])

  // Auto-generate as soon as an image is available and existing questions are loaded
  useEffect(() => {
    console.log('Generation effect triggered:', {
      imageDataUrl: !!imageDataUrl,
      existingQuestions: existingQuestions,
      existingQuestionsUndefined: existingQuestions === undefined,
      hasGenerated
    })

    if (imageDataUrl && existingQuestions !== undefined && !hasGenerated) {
      console.log('Starting generation...')
      setHasGenerated(true)
      void handleGenerate()
    }
  }, [imageDataUrl, existingQuestions, hasGenerated, handleGenerate])

  const handleAnswerChange = useCallback((value: string) => {
    setAnswers((prev) => {
      const next = [...prev]
      next[currentIndex] = value
      return next
    })
  }, [currentIndex])

  const handleNext = useCallback(async () => {
    // Stop recording for the current question and persist transcript
    let currentAnswer = answers[currentIndex]
    try {
      if (isRecording) {
        mediaRecorderRef.current?.stop()
      }
      if (liveTranscript.trim().length > 0) {
        currentAnswer = liveTranscript.trim()
        setAnswers((prev) => {
          const next = [...prev]
          next[currentIndex] = currentAnswer
          return next
        })
      }
    } catch { }
    setIsRecording(false)
    setLiveTranscript("")

    // If this is the last question and it's an existing question from the database, save the answer
    const isLastQuestion = currentIndex >= questions.length - 1
    const isExistingQuestion = existingQuestionId && currentIndex === questions.length - 1

    // eslint-disable-next-line no-console
    console.log('handleNext:', { currentIndex, questionsLength: questions.length, isLastQuestion, isExistingQuestion, existingQuestionId, currentAnswer })

    if (isExistingQuestion && currentAnswer && currentAnswer.trim()) {
      try {
        await addAnswer({
          questionId: existingQuestionId,
          text: currentAnswer.trim(),
          authorName: "berkeley bowl customer",
        })
        // eslint-disable-next-line no-console
        console.log('Saved answer to existing question:', currentAnswer.trim())
      } catch (err) {
        // eslint-disable-next-line no-console
        console.warn('Failed to save answer to existing question:', err)
      }
    }

    if (isLastQuestion) {
      setShowSummary(true)
      return
    }
    setCurrentIndex((idx) => Math.min(idx + 1, Math.max(0, questions.length - 1)))
  }, [currentIndex, questions.length, answers, isRecording, liveTranscript, existingQuestionId, addAnswer])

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
          try { mr.stop() } catch { }
        }, 10000)
      }

      mr.onstop = async () => {
        setIsRecording(false)
        try {
          mediaStreamRef.current?.getTracks().forEach((t) => t.stop())
        } catch { }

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
    } catch { }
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
          } catch { }
          try {
            if (audioRef.current.src) URL.revokeObjectURL(audioRef.current.src)
          } catch { }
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
      } catch { }
      try {
        if (audioRef.current) {
          audioRef.current.pause()
          if (audioRef.current.src) URL.revokeObjectURL(audioRef.current.src)
        }
      } catch { }
      try {
        mediaRecorderRef.current?.stop()
      } catch { }
      try {
        mediaStreamRef.current?.getTracks().forEach((t) => t.stop())
      } catch { }
      try {
        if (groqRequestControllerRef.current) groqRequestControllerRef.current.abort()
      } catch { }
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

  if (!imageDataUrl) return null

  return (
    <div className="question-flow">
      {error && <div className="error" style={{ marginTop: 8 }}>{error}</div>}
      {loading && <div className="loading">Generating questions…</div>}

      {/* Debug info */}

      {!loading && questions.length > 0 && !showSummary && (
        <div className="card">
          <div className="q-index">
            Question {currentIndex + 1} of {questions.length}
            {existingQuestionId && currentIndex === questions.length - 1 && (
              <span className="existing-question-badge">From Community</span>
            )}
          </div>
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
        .q-index { 
          font-size: 12px; 
          color: #cbd5e1; 
          display: flex; 
          justify-content: space-between; 
          align-items: center; 
        }
        .existing-question-badge {
          background: #10b981;
          color: white;
          padding: 2px 8px;
          border-radius: 12px;
          font-size: 10px;
          font-weight: 600;
        }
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