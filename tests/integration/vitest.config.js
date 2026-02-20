import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/integration/**/*.test.js'],
    testTimeout: 30000,
    hookTimeout: 60000,
    // Run integration tests sequentially — they share containers
    pool: 'forks',
    poolOptions: {
      forks: {
        singleFork: true,
      },
    },
    // Ensure containers have time to start
    setupFiles: ['tests/integration/setup/global-setup.js'],
  },
});
