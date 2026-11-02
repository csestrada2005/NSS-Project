import '@testing-library/jest-dom/vitest'
import { afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'

afterEach(() => {
  cleanup()
  // La memoria de datos del CRM no debe pasar de una prueba a otra (dataCache.ts se registra aquí al cargarse).
  ;(globalThis as { __clearDataCache?: () => void }).__clearDataCache?.()
})
