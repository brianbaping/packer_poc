const { defineConfig } = require('vitest/config');

module.exports = defineConfig({
  test: {
    // Workspace-wide test configuration
    workspace: [
      {
        extends: true,
        test: {
          name: 'server',
          root: './server',
          include: ['**/__tests__/**/*.test.{js,mjs}', '**/*.test.{js,mjs}'],
          environment: 'node',
          env: {
            NODE_ENV: 'test',
          },
        },
      },
      {
        extends: true,
        test: {
          name: 'shared',
          root: './packages/shared',
          include: ['**/__tests__/**/*.test.{js,jsx}', '**/*.test.{js,jsx}'],
          environment: 'happy-dom',
          env: {
            NODE_ENV: 'test',
          },
        },
      },
      {
        extends: true,
        test: {
          name: 'packer-app',
          root: './packages/packer-app',
          include: ['**/__tests__/**/*.test.{js,jsx}', '**/*.test.{js,jsx}'],
          environment: 'happy-dom',
          env: {
            NODE_ENV: 'test',
          },
        },
      },
      {
        extends: true,
        test: {
          name: 'supervisor-app',
          root: './packages/supervisor-app',
          include: ['**/__tests__/**/*.test.{js,jsx}', '**/*.test.{js,jsx}'],
          environment: 'happy-dom',
          env: {
            NODE_ENV: 'test',
          },
        },
      },
    ],

    // Global settings
    globals: true,
    restoreMocks: true,
    testTimeout: 10000,

    // Load test environment variables
    envFile: '.env.test',

    // Coverage configuration
    coverage: {
      provider: 'v8',
      reporter: ['text', 'text-summary', 'lcov', 'json-summary'],
      reportsDirectory: './coverage',

      // Enforce 70% line coverage threshold across all workspaces
      thresholds: {
        lines: 70,
        functions: 60,
        branches: 60,
        statements: 70,
      },

      // Include source files for coverage
      include: [
        'server/**/*.{js,mjs}',
        'packages/shared/src/**/*.{js,jsx}',
        'packages/packer-app/src/**/*.{js,jsx}',
        'packages/supervisor-app/src/**/*.{js,jsx}',
      ],

      // Exclude test files and configuration from coverage
      exclude: [
        '**/__tests__/**',
        '**/*.test.{js,jsx,mjs}',
        '**/*.spec.{js,jsx,mjs}',
        '**/node_modules/**',
        '**/dist/**',
        '**/coverage/**',
        'vitest.config.js',
        'vite.config.js',
        '**/vite.config.js',
        'server/server.js',
        'tests/**',
      ],
    },
  },
});
