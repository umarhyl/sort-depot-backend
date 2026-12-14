import { Router } from 'express';
import { asyncHandler } from '../lib/request';
import { requireAuth, requireRole } from '../middleware/auth';
import {
  createWargaHandler,
  deleteWargaHandler,
  listWargaHandler,
  updateWargaHandler,
} from '../controllers/warga.controller';

const router = Router();

router.use(requireAuth, requireRole('PENGURUS'));

router.get('/', asyncHandler(listWargaHandler));
router.post('/', asyncHandler(createWargaHandler));
router.put('/:id', asyncHandler(updateWargaHandler));
router.delete('/:id', asyncHandler(deleteWargaHandler));

export default router;
