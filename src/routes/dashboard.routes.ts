import { Router } from 'express';
import { asyncHandler } from '../lib/request';
import { requireAuth } from '../middleware/auth';
import { getDashboardSummaryHandler } from '../controllers/dashboard.controller';

const router = Router();

router.get('/summary', requireAuth, asyncHandler(getDashboardSummaryHandler));

export default router;
