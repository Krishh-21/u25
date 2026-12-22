import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  test: {
    include: ['tests/**/*.test.ts', 'web/src/**/*.test.{ts,tsx}'],
    environment: 'node',
    maxWorkers: 3,
    testTimeout: 15_000,
    coverage: {
      provider: 'v8',
      include: ['server/**/*.ts', 'shared/**/*.ts', 'web/src/**/*.{ts,tsx}'],
      exclude: ['**/*.test.*', '**/*.d.ts'],
      reporter: ['text', 'html', 'json', 'json-summary'],
      thresholds: { statements: 80, lines: 80, branches: 80, functions: 80 },
    },
  },
})
