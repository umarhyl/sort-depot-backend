import { Router } from 'express';
import { asyncHandler } from '../lib/request';
import { requireAuth, requireRole } from '../middleware/auth';
import {
  approveSetoranHandler,
  cancelSetoranHandler,
  completeSetoranHandler,
  createSetoranHandler,
  deleteSetoranHandler,
  getSetoranDetailHandler,
  listSetoranHandler,
  rejectSetoranHandler,
  updateSetoranHandler,
} from '../controllers/setoran.controller';

const router = Router();

router.use(requireAuth);

router.get('/', asyncHandler(listSetoranHandler));
router.get('/:id', asyncHandler(getSetoranDetailHandler));
router.post('/', asyncHandler(createSetoranHandler));
router.put('/:id', asyncHandler(updateSetoranHandler));
router.delete('/:id', asyncHandler(deleteSetoranHandler));

// Aksi transisi status (BE-06): khusus Pengurus Bank Sampah
router.post('/:id/approve', requireRole('PENGURUS'), asyncHandler(approveSetoranHandler));
router.post('/:id/reject', requireRole('PENGURUS'), asyncHandler(rejectSetoranHandler));
router.post('/:id/complete', requireRole('PENGURUS'), asyncHandler(completeSetoranHandler));
router.post('/:id/cancel', requireRole('PENGURUS'), asyncHandler(cancelSetoranHandler));

export default router;
