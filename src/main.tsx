import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

// StrictMode 비활성화 - 개발 환경에서 이중 실행 방지
createRoot(document.getElementById('root')!).render(
  <App />
)
