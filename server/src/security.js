import jwt from 'jsonwebtoken';
import { config } from './config.js';
import { pool } from './db.js';

export function createToken(user) {
  return jwt.sign(
    { sub: user.id, role: user.role },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn, issuer: 'zanqyzmeti-api', audience: 'zanqyzmeti-app' }
  );
}

export async function requireAuth(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'AUTH_REQUIRED', message: 'Войдите в аккаунт.' });
    const payload = jwt.verify(token, config.jwtSecret, {
      issuer: 'zanqyzmeti-api',
      audience: 'zanqyzmeti-app'
    });
    const result = await pool.query(
      'SELECT id, full_name, phone, role, status, chamber_id FROM users WHERE id = $1',
      [payload.sub]
    );
    const user = result.rows[0];
    if (!user || user.status !== 'ACTIVE') {
      return res.status(401).json({ error: 'ACCOUNT_UNAVAILABLE', message: 'Аккаунт недоступен.' });
    }
    req.user = user;
    return next();
  } catch {
    return res.status(401).json({ error: 'INVALID_TOKEN', message: 'Сессия недействительна. Войдите снова.' });
  }
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'FORBIDDEN', message: 'Недостаточно прав для этого действия.' });
    }
    return next();
  };
}

export async function requireVerifiedConsultant(req, res, next) {
  if (!['CONSULTANT', 'ADVOCATE'].includes(req.user?.role)) {
    return res.status(403).json({ error: 'PROFESSIONAL_ONLY', message: 'Действие доступно юридическим консультантам и адвокатам.' });
  }
  try {
    const result = await pool.query(
      "SELECT verification_status FROM consultant_profiles WHERE user_id = $1",
      [req.user.id]
    );
    if (result.rows[0]?.verification_status !== 'VERIFIED') {
      return res.status(403).json({
        error: 'CONSULTANT_NOT_VERIFIED',
        message: 'Палата должна подтвердить ваш профессиональный профиль. До подтверждения отправка предложений и публикация времени консультаций недоступны.'
      });
    }
    return next();
  } catch (error) {
    return next(error);
  }
}
