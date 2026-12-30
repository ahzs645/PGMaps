import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { ThemeProvider } from '@/lib/theme/ThemeProvider'
import '@pgmaps/geo-toolkit/styles.css'
import '@/index.css'
import Simulator from '@/pages/DevMichaelSimulator'

createRoot(document.getElementById('root')!).render(
  <MemoryRouter initialEntries={['/dev/michael-simulator']}>
    <ThemeProvider forcedTheme="dark">
      <Simulator />
    </ThemeProvider>
  </MemoryRouter>,
)
