import { rateLimit } from 'express-rate-limit';
import { Router } from 'express';
import { asyncHandler } from '../lib/request';
import { requireAuth } from '../middleware/auth';
import { loginHandler, logoutHandler, meHandler, registerHandler } from '../controllers/auth.controller';

const router = Router();
const authLimit = rateLimit({
  windowMs: 60_000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { code: 'RATE_LIMIT', message: 'Terlalu banyak percobaan. Tunggu satu menit.', details: [] } },
});

router.post('/login', authLimit, asyncHandler(loginHandler));
router.post('/register', authLimit, asyncHandler(registerHandler));
router.post('/logout', asyncHandler(logoutHandler));
router.get('/me', requireAuth, asyncHandler(meHandler));

export default router;
