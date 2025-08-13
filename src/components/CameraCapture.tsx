import { useCallback, useEffect, useRef, useState } from 'react'
import QuestionGenerator from './QuestionGenerator'
 

type FacingMode = 'environment' | 'user'

export default function CameraCapture() {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)

  const [isStreaming, setIsStreaming] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [capturedDataUrl, setCapturedDataUrl] = useState<string | null>(null)
  const [sessionId, setSessionId] = useState<string | null>(null)

  // Removed Convex: no backend persistence for session or image metadata

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
    if (videoRef.current) {
      try {
        videoRef.current.srcObject = null
      } catch {}
    }
    setIsStreaming(false)
  }, [])

  const startStream = useCallback(async (mode: FacingMode) => {
    setErrorMessage(null)
    stopStream()
    try {
      const constraints: MediaStreamConstraints = {
        video: { facingMode: { ideal: mode }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      }
      const stream = await navigator.mediaDevices.getUserMedia(constraints)
      streamRef.current = stream
      if (videoRef.current) {
        const video = videoRef.current
        video.srcObject = stream
        try {
          await video.play()
        } catch (e: any) {
          const message: string = e?.message || ''
          const name: string = e?.name || ''
          // Ignore benign interruptions caused by rapid source changes/teardown
          if (
            name === 'AbortError' ||
            /interrupted by a new load request/i.test(message)
          ) {
            // no-op
          } else {
            throw e
          }
        }
      }
      setIsStreaming(true)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Camera access failed'
      setErrorMessage(message)
      setIsStreaming(false)
    }
  }, [stopStream])

  const handleCapture = useCallback(async () => {
    const video = videoRef.current
    const canvas = canvasRef.current
    if (!video || !canvas) return

    const width = video.videoWidth
    const height = video.videoHeight
    if (!width || !height) return

    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.drawImage(video, 0, 0, width, height)
    const dataUrl = canvas.toDataURL('image/jpeg', 0.92)
    setCapturedDataUrl(dataUrl)
    // Stop and release the camera immediately after capturing
    stopStream()
    
    let id: string
    try {
      id = crypto.randomUUID()
    } catch {
      // Fallback if randomUUID is unavailable
      id = `${Date.now()}-${Math.random().toString(36).slice(2)}`
    }
    
    setSessionId(id)
    sessionStorage.setItem('activeSessionId', id)
    
    // No backend persistence
  }, [])

  // All alternate inputs (switch camera, upload, retake) removed per requirements

  useEffect(() => {
    // Attempt to start camera on mount for a smoother UX
    startStream('environment')
    // Restore any in-progress session id
    const existing = sessionStorage.getItem('activeSessionId')
    if (existing) setSessionId(existing)
    return () => {
      stopStream()
    }
  }, [startStream, stopStream])

  return (
    <div className="camera-container">
      {!capturedDataUrl && (
        <div className="preview-area">
          <video ref={videoRef} playsInline muted className="camera-video" />
          <canvas ref={canvasRef} className="hidden-canvas" />
        </div>
      )}

      {errorMessage && (
        <div className="error">
          {errorMessage}
        </div>
      )}

      {!capturedDataUrl ? (
        <div className="controls single">
          <button className="primary" onClick={handleCapture} disabled={!isStreaming}>
            Take Photo
          </button>
        </div>
      ) : (
        <QuestionGenerator imageDataUrl={capturedDataUrl} sessionId={sessionId} />
      )}

      <style>{`
        .camera-container {
          display: flex;
          flex-direction: column;
          gap: 12px;
          padding: 12px;
        }
        .preview-area {
          position: relative;
          width: 100%;
          aspect-ratio: 3 / 4;
          background: #111;
          border-radius: 12px;
          overflow: hidden;
        }
        .camera-video {
          width: 100%;
          height: 100%;
          object-fit: cover;
        }
        .hidden-canvas { display: none; }
        .controls.single {
          display: grid;
          grid-template-columns: 1fr;
        }
        button {
          appearance: none;
          border: none;
          padding: 12px 16px;
          border-radius: 10px;
          font-size: 16px;
          background: #4f46e5;
          color: white;
        }
        button:disabled { opacity: 0.6; }
        .error {
          background: #fee2e2;
          color: #991b1b;
          padding: 10px;
          border-radius: 8px;
          font-size: 14px;
        }
      `}</style>
    </div>
  )
}



