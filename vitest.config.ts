/// <reference types="vitest/config" />
import { getViteConfig } from 'astro/config';

/**
 * Unit tests run through Astro's own Vite config so `import.meta.glob`, `import.meta.env`
 * and the tsconfig `@/` alias behave exactly as they do in the site build.
 */
export default getViteConfig({
  test: {
    include: ['tests/unit/**/*.test.ts', 'oauth-worker/test/**/*.test.{js,mjs,ts}'],
    environment: 'node',
    restoreMocks: true,
    // Deterministic "today" for the establishment-date logic.
    env: { ZAC_NOW: '2026-12-19' },
  },
});
