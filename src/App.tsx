import './App.css'
import CameraCapture from './components/CameraCapture'

function App() {
  return (
    <div className="app-root">
      <header className="app-header">
        <h1>Pointsy Reviews</h1>
        <p>The best way to review your purchases.</p>
      </header>
      <main>
        <CameraCapture />
      </main>
    </div>
  )
}

export default App
