'use strict';

const { describe, it, expect, vi } = require('vitest');
const { z } = require('zod');
const { validateBody, validateQuery } = require('../validation.middleware');

describe('Validation Middleware', () => {
  describe('validateBody()', () => {
    const schema = z.object({
      name: z.string().min(1),
      age: z.number().optional(),
    });

    it('returns 400 when body has missing required field', () => {
      const middleware = validateBody(schema);
      const req = { body: {} };
      const res = {
        status: vi.fn().mockReturnThis(),
        json: vi.fn().mockReturnThis(),
      };
      const next = vi.fn();

      middleware(req, res, next);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          error: 'Validation Error',
          details: expect.arrayContaining([
            expect.objectContaining({ field: 'name' }),
          ]),
        })
      );
      expect(next).not.toHaveBeenCalled();
    });

    it('passes req to next() when body is valid', () => {
      const middleware = validateBody(schema);
      const req = { body: { name: 'Test' } };
      const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
      const next = vi.fn();

      middleware(req, res, next);

      expect(next).toHaveBeenCalled();
      expect(req.body.name).toBe('Test');
    });

    it('uses parsed data (coercion applied)', () => {
      const coercedSchema = z.object({
        count: z.coerce.number(),
      });
      const middleware = validateBody(coercedSchema);
      const req = { body: { count: '42' } };
      const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
      const next = vi.fn();

      middleware(req, res, next);

      expect(next).toHaveBeenCalled();
      expect(req.body.count).toBe(42);
    });
  });

  describe('validateQuery()', () => {
    const schema = z.object({
      page: z.coerce.number().min(1).default(1),
    });

    it('validates query params', () => {
      const middleware = validateQuery(schema);
      const req = { query: { page: '2' } };
      const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
      const next = vi.fn();

      middleware(req, res, next);

      expect(next).toHaveBeenCalled();
      expect(req.query.page).toBe(2);
    });
  });
});
