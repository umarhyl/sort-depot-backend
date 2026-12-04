import { Router } from 'express';
import { asyncHandler } from '../lib/request';
import { getSetoranFormOptionsHandler } from '../controllers/options.controller';

const router = Router();

router.get('/setoran-form', asyncHandler(getSetoranFormOptionsHandler));

export default router;
