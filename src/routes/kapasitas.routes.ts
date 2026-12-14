import { Router } from 'express';
import { asyncHandler } from '../lib/request';
import { requireAuth, requireRole } from '../middleware/auth';
import {
  angkutKapasitasHandler,
  createKapasitasHandler,
  listKapasitasHandler,
  updateKapasitasHandler,
} from '../controllers/kapasitas.controller';

const router = Router();

router.get('/', requireAuth, asyncHandler(listKapasitasHandler));
router.post('/', requireAuth, requireRole('PENGURUS'), asyncHandler(createKapasitasHandler));
router.post('/:id/angkut', requireAuth, requireRole('PENGURUS'), asyncHandler(angkutKapasitasHandler));
router.put('/:id', requireAuth, requireRole('PENGURUS'), asyncHandler(updateKapasitasHandler));

export default router;
