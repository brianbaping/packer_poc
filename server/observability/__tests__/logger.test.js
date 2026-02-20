'use strict';

const { describe, it, expect, vi, beforeEach } = require('vitest');

describe('logger', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('exports a pino logger instance', () => {
    const { logger } = require('../logger');
    expect(logger).toBeDefined();
    expect(typeof logger.info).toBe('function');
    expect(typeof logger.warn).toBe('function');
    expect(typeof logger.error).toBe('function');
  });

  it('logger has level configurable via LOG_LEVEL env var', () => {
    const original = process.env.LOG_LEVEL;
    process.env.LOG_LEVEL = 'debug';
    vi.resetModules();
    const { logger } = require('../logger');
    expect(logger.level).toBe('debug');
    process.env.LOG_LEVEL = original || '';
  });

  it('defaults level to info when LOG_LEVEL is unset', () => {
    const original = process.env.LOG_LEVEL;
    delete process.env.LOG_LEVEL;
    vi.resetModules();
    const { logger } = require('../logger');
    expect(logger.level).toBe('info');
    if (original) process.env.LOG_LEVEL = original;
  });

  it('exports createChildLogger that returns a child logger', () => {
    const { createChildLogger } = require('../logger');
    const child = createChildLogger({ module: 'test' });
    expect(child).toBeDefined();
    expect(typeof child.info).toBe('function');
  });
});
