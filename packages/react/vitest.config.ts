import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./test/setup.ts'],
    include: ['test/**/*.test.{ts,tsx}'],
    // DNK-125: the form a respondent fills is measured, with the same floor as Studio.
    coverage: { provider: 'v8', include: ['src/**'], thresholds: { lines: 70 } },
  },
});
