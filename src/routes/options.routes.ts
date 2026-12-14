import { Router } from 'express';
import { asyncHandler } from '../lib/request';
import { requireAuth } from '../middleware/auth';
import { getSetoranFormOptionsHandler } from '../controllers/options.controller';

const router = Router();

router.get('/setoran-form', requireAuth, asyncHandler(getSetoranFormOptionsHandler));

export default router;
