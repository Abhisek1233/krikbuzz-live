import jwt from 'jsonwebtoken';

/**
 * Extracts and verifies the Bearer JWT on incoming requests.
 * Returns 401 when missing, malformed, or expired.
 * @param {string} jwtSecret
 */
export function createRequireAuth(jwtSecret) {
  return function requireAuth(req, res, next) {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const token = header.slice('Bearer '.length).trim();
    if (!token) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    try {
      const payload = jwt.verify(token, jwtSecret);
      const userId = Number(payload.sub);
      if (!Number.isInteger(userId) || userId <= 0) {
        return res.status(401).json({ error: 'Invalid or expired token' });
      }
      req.user = {
        id: userId,
        email: payload.email,
        name: payload.name,
        role: payload.role,
      };
      return next();
    } catch {
      return res.status(401).json({ error: 'Invalid or expired token' });
    }
  };
}

/**
 * Enforces role-based access after requireAuth.
 * @param {...('fan' | 'admin')} allowedRoles
 */
export function requireRole(...allowedRoles) {
  return function roleGuard(req, res, next) {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Forbidden: insufficient role' });
    }
    return next();
  };
}
