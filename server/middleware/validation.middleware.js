'use strict';

/**
 * Validation Middleware
 *
 * Factory function that creates Express middleware using Zod schemas.
 */

/**
 * Create a body validation middleware from a Zod schema.
 * @param {import('zod').ZodType} zodSchema
 * @returns {Function} Express middleware
 */
function validateBody(zodSchema) {
  return (req, res, next) => {
    const result = zodSchema.safeParse(req.body);
    if (!result.success) {
      return res.status(400).json({
        error: 'Validation Error',
        details: result.error.issues.map((issue) => ({
          field: issue.path.join('.'),
          message: issue.message,
          code: issue.code,
        })),
      });
    }
    req.body = result.data; // Use parsed/coerced data
    next();
  };
}

/**
 * Create a query params validation middleware from a Zod schema.
 * @param {import('zod').ZodType} zodSchema
 * @returns {Function} Express middleware
 */
function validateQuery(zodSchema) {
  return (req, res, next) => {
    const result = zodSchema.safeParse(req.query);
    if (!result.success) {
      return res.status(400).json({
        error: 'Validation Error',
        details: result.error.issues.map((issue) => ({
          field: issue.path.join('.'),
          message: issue.message,
          code: issue.code,
        })),
      });
    }
    req.query = result.data;
    next();
  };
}

module.exports = { validateBody, validateQuery };
