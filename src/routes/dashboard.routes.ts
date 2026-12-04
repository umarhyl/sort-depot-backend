import { Router } from 'express';
import { asyncHandler } from '../lib/request';
import { getDashboardSummaryHandler } from '../controllers/dashboard.controller';

const router = Router();

router.get('/summary', asyncHandler(getDashboardSummaryHandler));

export default router;
