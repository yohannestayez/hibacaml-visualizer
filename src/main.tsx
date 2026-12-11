import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import 'katex/dist/katex.min.css'
import './index.css'
import documentSource from '@/model/fixtures/hibacaml-architecture.json?raw'
import { loadGraph } from '@/model/load-graph'
import { workspaceStore } from '@/store/use-workspace'

const root = document.getElementById('root')
if (!root) throw new Error('Missing app root')

const result = loadGraph(documentSource)
if (result.ok) workspaceStore.getState().setGraph(result.graph)

createRoot(root).render(
  <StrictMode>
    <App issues={result.ok ? [] : result.issues} />
  </StrictMode>,
)
