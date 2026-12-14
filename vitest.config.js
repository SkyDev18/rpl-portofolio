import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js'], // tests/e2e/*.spec.js belong to Playwright, not Vitest
  },
});
