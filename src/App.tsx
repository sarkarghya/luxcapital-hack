import './App.css'
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom'
import CameraCapture from './components/CameraCapture'
import StorePage from './components/StorePage'

function HomePage() {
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

function App() {
  return (
    <Router>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/reviews" element={<StorePage />} />
      </Routes>
    </Router>
  )
}

export default App
