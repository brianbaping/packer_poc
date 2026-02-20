const { defineWorkspace } = require('vitest/config');
const react = require('@vitejs/plugin-react');

module.exports = defineWorkspace([
  {
    extends: './vitest.config.js',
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
    extends: './vitest.config.js',
    plugins: [react()],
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
    extends: './vitest.config.js',
    plugins: [react()],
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
    extends: './vitest.config.js',
    plugins: [react()],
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
]);
