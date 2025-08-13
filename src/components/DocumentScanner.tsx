import { useCallback, useEffect, useRef, useState } from 'react'

type FacingMode = 'environment' | 'user'

interface CornerPoints {
  topLeftCorner: { x: number; y: number }
  topRightCorner: { x: number; y: number }
  bottomLeftCorner: { x: number; y: number }
  bottomRightCorner: { x: number; y: number }
}

// Browser-adapted jscanify functionality
class DocumentDetector {
  private cv: any

  constructor(cv: any) {
    this.cv = cv
  }

  /**
   * Calculates distance between two points
   * (currently unused)
   */
  // private distance(p1: { x: number; y: number }, p2: { x: number; y: number }): number {
  //   return Math.hypot(p1.x - p2.x, p1.y - p2.y)
  // }

  /**
   * Finds the contour of the paper within the image
   */
  findPaperContour(img: any) {
    const imgGray = new this.cv.Mat()
    this.cv.cvtColor(img, imgGray, this.cv.COLOR_RGBA2GRAY)

    const imgBlur = new this.cv.Mat()
    this.cv.GaussianBlur(
      imgGray,
      imgBlur,
      new this.cv.Size(5, 5),
      0,
      0,
      this.cv.BORDER_DEFAULT
    )

    const imgCanny = new this.cv.Mat()
    this.cv.Canny(imgBlur, imgCanny, 75, 200)

    let contours = new this.cv.MatVector()
    let hierarchy = new this.cv.Mat()

    this.cv.findContours(
      imgCanny,
      contours,
      hierarchy,
      this.cv.RETR_EXTERNAL,
      this.cv.CHAIN_APPROX_SIMPLE
    )

    let maxArea = 0
    let maxContourIndex = -1
    for (let i = 0; i < contours.size(); ++i) {
      let contour = contours.get(i)
      let contourArea = this.cv.contourArea(contour)
      
      // Only consider contours with significant area (at least 1000 pixels)
      if (contourArea > maxArea && contourArea > 1000) {
        maxArea = contourArea
        maxContourIndex = i
      }
    }

    const maxContour = maxContourIndex >= 0 ? contours.get(maxContourIndex) : null

    // Cleanup
    imgGray.delete()
    imgBlur.delete()
    imgCanny.delete()
    contours.delete()
    hierarchy.delete()

    return maxContour
  }

  /**
   * Calculates the corner points of a contour
   */
  getCornerPoints(contour: any): CornerPoints | null {
    if (!contour) return null

    // Approximate the contour to a polygon
    let approx = new this.cv.Mat()
    let epsilon = 0.02 * this.cv.arcLength(contour, true)
    this.cv.approxPolyDP(contour, approx, epsilon, true)

    // If we don't get 4 points, try to get the bounding rectangle
    if (approx.total() !== 4) {
      let rect = this.cv.boundingRect(contour)
      approx.delete()
      
      return {
        topLeftCorner: { x: rect.x, y: rect.y },
        topRightCorner: { x: rect.x + rect.width, y: rect.y },
        bottomLeftCorner: { x: rect.x, y: rect.y + rect.height },
        bottomRightCorner: { x: rect.x + rect.width, y: rect.y + rect.height }
      }
    }

    // Extract the 4 corner points
    const points = []
    for (let i = 0; i < approx.rows; i++) {
      const point = {
        x: approx.data32S[i * 2],
        y: approx.data32S[i * 2 + 1]
      }
      points.push(point)
    }

    // Sort points to identify corners
    // Top-left: smallest x + y
    // Top-right: largest x, smallest y
    // Bottom-left: smallest x, largest y  
    // Bottom-right: largest x + y
    points.sort((a, b) => (a.x + a.y) - (b.x + b.y))
    const topLeft = points[0]
    const bottomRight = points[3]

    points.sort((a, b) => (a.x - a.y) - (b.x - b.y))
    const topRight = points[3]
    const bottomLeft = points[0]

    approx.delete()

    return {
      topLeftCorner: topLeft,
      topRightCorner: topRight,
      bottomLeftCorner: bottomLeft,
      bottomRightCorner: bottomRight
    }
  }
}

export default function DocumentScanner() {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const detectorRef = useRef<DocumentDetector | null>(null)
  const animationRef = useRef<number | null>(null)

  const [facingMode, setFacingMode] = useState<FacingMode>('environment')
  const [isStreaming, setIsStreaming] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [isOpenCvReady, setIsOpenCvReady] = useState(false)
  const [cornerPoints, setCornerPoints] = useState<CornerPoints | null>(null)

  // Initialize OpenCV
  useEffect(() => {
    const loadOpenCV = async () => {
      try {
        // Load OpenCV from the existing opencv.js file
        const script = document.createElement('script')
        script.src = './src/components/opencv.js'
        script.async = true
        
        script.onload = () => {
          // @ts-ignore
          if (window.cv) {
            // @ts-ignore
            window.cv.onRuntimeInitialized = () => {
              // @ts-ignore
              detectorRef.current = new DocumentDetector(window.cv)
              setIsOpenCvReady(true)
              console.log('OpenCV.js is ready')
            }
          }
        }
        
        document.head.appendChild(script)
      } catch (error) {
        console.error('Failed to load OpenCV:', error)
        setErrorMessage('Failed to load OpenCV')
      }
    }

    loadOpenCV()
  }, [])

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
    if (animationRef.current) {
      cancelAnimationFrame(animationRef.current)
      animationRef.current = null
    }
    setIsStreaming(false)
  }, [])

  const startStream = useCallback(async (mode: FacingMode) => {
    setErrorMessage(null)
    stopStream()
    
    if (!isOpenCvReady) {
      setErrorMessage('OpenCV is not ready yet')
      return
    }

    try {
      const constraints: MediaStreamConstraints = {
        video: { 
          facingMode: { ideal: mode }, 
          width: { ideal: 1280 }, 
          height: { ideal: 720 } 
        },
        audio: false,
      }
      
      const stream = await navigator.mediaDevices.getUserMedia(constraints)
      streamRef.current = stream
      
      if (videoRef.current) {
        videoRef.current.srcObject = stream
        await videoRef.current.play()
      }
      
      setIsStreaming(true)
      startDocumentDetection()
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Camera access failed'
      setErrorMessage(message)
      setIsStreaming(false)
    }
  }, [stopStream, isOpenCvReady])

  const startDocumentDetection = useCallback(() => {
    const processFrame = () => {
      const video = videoRef.current
      const canvas = canvasRef.current
      const overlayCanvas = overlayCanvasRef.current
      const detector = detectorRef.current

      if (!video || !canvas || !overlayCanvas || !detector || !isStreaming) {
        return
      }

      const width = video.videoWidth
      const height = video.videoHeight
      
      if (!width || !height) {
        animationRef.current = requestAnimationFrame(processFrame)
        return
      }

      // Set canvas dimensions
      canvas.width = width
      canvas.height = height
      overlayCanvas.width = width
      overlayCanvas.height = height

      const ctx = canvas.getContext('2d')
      const overlayCtx = overlayCanvas.getContext('2d')
      
      if (!ctx || !overlayCtx) {
        animationRef.current = requestAnimationFrame(processFrame)
        return
      }

      // Draw video frame to canvas
      ctx.drawImage(video, 0, 0, width, height)

      try {
        // @ts-ignore
        const src = window.cv.imread(canvas)
        const contour = detector.findPaperContour(src)
        const corners = detector.getCornerPoints(contour)

        // Clear overlay
        overlayCtx.clearRect(0, 0, width, height)

        if (corners) {
          setCornerPoints(corners)
          console.log('Document corners detected:', corners)

          // Draw corner points and border
          overlayCtx.strokeStyle = '#00ff00'
          overlayCtx.lineWidth = 3
          overlayCtx.fillStyle = '#00ff00'

          // Draw connecting lines
          overlayCtx.beginPath()
          overlayCtx.moveTo(corners.topLeftCorner.x, corners.topLeftCorner.y)
          overlayCtx.lineTo(corners.topRightCorner.x, corners.topRightCorner.y)
          overlayCtx.lineTo(corners.bottomRightCorner.x, corners.bottomRightCorner.y)
          overlayCtx.lineTo(corners.bottomLeftCorner.x, corners.bottomLeftCorner.y)
          overlayCtx.lineTo(corners.topLeftCorner.x, corners.topLeftCorner.y)
          overlayCtx.stroke()

          // Draw corner circles
          const drawCorner = (corner: { x: number; y: number }) => {
            overlayCtx.beginPath()
            overlayCtx.arc(corner.x, corner.y, 8, 0, 2 * Math.PI)
            overlayCtx.fill()
          }

          drawCorner(corners.topLeftCorner)
          drawCorner(corners.topRightCorner)
          drawCorner(corners.bottomLeftCorner)
          drawCorner(corners.bottomRightCorner)
        } else {
          setCornerPoints(null)
        }

        // Cleanup OpenCV matrices
        src.delete()
        if (contour) contour.delete()
      } catch (error) {
        console.error('Error processing frame:', error)
      }

      animationRef.current = requestAnimationFrame(processFrame)
    }

    processFrame()
  }, [isStreaming])

  const handleSwitchCamera = useCallback(() => {
    const next: FacingMode = facingMode === 'environment' ? 'user' : 'environment'
    setFacingMode(next)
    startStream(next)
  }, [facingMode, startStream])

  useEffect(() => {
    if (isOpenCvReady) {
      startStream(facingMode)
    }
    
    return () => {
      stopStream()
    }
  }, [facingMode, startStream, stopStream, isOpenCvReady])

  return (
    <div className="document-scanner">
      <div className="preview-area">
        <video 
          ref={videoRef} 
          playsInline 
          muted 
          className="camera-video"
        />
        <canvas 
          ref={canvasRef} 
          className="hidden-canvas" 
        />
        <canvas 
          ref={overlayCanvasRef} 
          className="overlay-canvas" 
        />
      </div>

      {errorMessage && (
        <div className="error">
          {errorMessage}
        </div>
      )}

      {cornerPoints && (
        <div className="corner-info">
          <h3>Document Detected!</h3>
          <div className="corners">
            <div>TL: ({cornerPoints.topLeftCorner.x.toFixed(0)}, {cornerPoints.topLeftCorner.y.toFixed(0)})</div>
            <div>TR: ({cornerPoints.topRightCorner.x.toFixed(0)}, {cornerPoints.topRightCorner.y.toFixed(0)})</div>
            <div>BL: ({cornerPoints.bottomLeftCorner.x.toFixed(0)}, {cornerPoints.bottomLeftCorner.y.toFixed(0)})</div>
            <div>BR: ({cornerPoints.bottomRightCorner.x.toFixed(0)}, {cornerPoints.bottomRightCorner.y.toFixed(0)})</div>
          </div>
        </div>
      )}

      <div className="controls">
        <button 
          onClick={handleSwitchCamera} 
          disabled={!isStreaming}
        >
          Switch Camera
        </button>
        {!isStreaming && isOpenCvReady && (
          <button onClick={() => startStream(facingMode)}>
            Enable Camera
          </button>
        )}
        {!isOpenCvReady && (
          <div className="loading">Loading OpenCV...</div>
        )}
      </div>

      <style>{`
        .document-scanner {
          display: flex;
          flex-direction: column;
          gap: 12px;
          padding: 12px;
          max-width: 800px;
          margin: 0 auto;
        }
        
        .preview-area {
          position: relative;
          width: 100%;
          aspect-ratio: 16 / 9;
          background: #111;
          border-radius: 12px;
          overflow: hidden;
        }
        
        .camera-video {
          width: 100%;
          height: 100%;
          object-fit: cover;
        }
        
        .hidden-canvas { 
          display: none; 
        }
        
        .overlay-canvas {
          position: absolute;
          top: 0;
          left: 0;
          width: 100%;
          height: 100%;
          pointer-events: none;
        }
        
        .controls {
          display: flex;
          gap: 10px;
          justify-content: center;
        }
        
        button {
          appearance: none;
          border: none;
          padding: 12px 24px;
          border-radius: 10px;
          font-size: 16px;
          background: #4f46e5;
          color: white;
          cursor: pointer;
        }
        
        button:disabled { 
          opacity: 0.6; 
          cursor: not-allowed;
        }
        
        .error {
          background: #fee2e2;
          color: #991b1b;
          padding: 12px;
          border-radius: 8px;
          font-size: 14px;
          text-align: center;
        }
        
        .corner-info {
          background: #f0f9ff;
          border: 2px solid #0ea5e9;
          border-radius: 8px;
          padding: 12px;
          text-align: center;
        }
        
        .corner-info h3 {
          margin: 0 0 8px 0;
          color: #0ea5e9;
          font-size: 16px;
        }
        
        .corners {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 8px;
          font-family: monospace;
          font-size: 12px;
          color: #0369a1;
        }
        
        .loading {
          text-align: center;
          padding: 12px;
          background: #fef3c7;
          color: #92400e;
          border-radius: 8px;
        }
      `}</style>
    </div>
  )
}
