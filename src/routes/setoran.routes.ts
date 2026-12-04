import { Router } from 'express';
import { asyncHandler } from '../lib/request';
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

router.get('/', asyncHandler(listSetoranHandler));
router.get('/:id', asyncHandler(getSetoranDetailHandler));
router.post('/', asyncHandler(createSetoranHandler));
router.put('/:id', asyncHandler(updateSetoranHandler));
router.delete('/:id', asyncHandler(deleteSetoranHandler));

// Aksi transisi status (BE-06)
router.post('/:id/approve', asyncHandler(approveSetoranHandler));
router.post('/:id/reject', asyncHandler(rejectSetoranHandler));
router.post('/:id/complete', asyncHandler(completeSetoranHandler));
router.post('/:id/cancel', asyncHandler(cancelSetoranHandler));

export default router;
