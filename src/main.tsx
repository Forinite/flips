import { createRoot } from 'react-dom/client'
import '@fontsource-variable/ibm-plex-sans/index.css'
import '@fontsource/merriweather/400.css'
import '@fontsource/merriweather/700.css'
import '@fontsource/oswald/400.css'
import '@fontsource/oswald/600.css'
import '@fontsource/bangers/400.css'
import '@fontsource/caveat/400.css'
import '@fontsource/caveat/700.css'
import '@fontsource/pacifico/400.css'
import '@fontsource/special-elite/400.css'
import '@fontsource/press-start-2p/400.css'
import './ui/style.css'
import './ui/mobile/mobile.css'
import { App } from './ui/App'
import * as E from './state/editor'
import { get, set } from './state/store'
import * as DB from './engine/storage'
import { runExport } from './export/exporter'

createRoot(document.getElementById('root')!).render(<App />)
// Hooks for the automated workflow tests in e2e/.
if (import.meta.env.DEV || location.search.includes('test')) (window as any).flip = { E, get, set, DB, runExport }
