import type { Request, RequestHandler } from 'express';

/** Limiteur en mémoire (suffisant pour une seule instance du serveur). */
export function rateLimit(
  max: number,
  windowMs: number,
  keyOf: (req: Request) => string = (req) => req.ip ?? 'inconnu'
): RequestHandler {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return (req, res, next) => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
    const key = keyOf(req);
    const entry = hits.get(key) ?? { count: 0, resetAt: now + windowMs };
    hits.set(key, entry);
    if (++entry.count > max) {
      res.setHeader('Retry-After', String(Math.ceil((entry.resetAt - now) / 1000)));
      res.status(429).json({ error: 'Trop de tentatives. Réessayez plus tard.' });
      return;
    }
    next();
  };
}
