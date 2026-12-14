import { Router } from 'express';
import { asyncHandler } from '../lib/request';
import { requireAuth } from '../middleware/auth';
import { loginHandler, logoutHandler, meHandler, registerHandler } from '../controllers/auth.controller';

const router = Router();

router.post('/login', asyncHandler(loginHandler));
router.post('/register', asyncHandler(registerHandler));
router.post('/logout', asyncHandler(logoutHandler));
router.get('/me', requireAuth, asyncHandler(meHandler));

export default router;
