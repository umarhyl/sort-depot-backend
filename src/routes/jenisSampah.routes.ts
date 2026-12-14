import { Router } from 'express';
import { asyncHandler } from '../lib/request';
import { requireAuth, requireRole } from '../middleware/auth';
import {
  createJenisSampahHandler,
  deleteJenisSampahHandler,
  listJenisSampahHandler,
  updateJenisSampahHandler,
} from '../controllers/jenisSampah.controller';

const router = Router();

router.get('/', requireAuth, asyncHandler(listJenisSampahHandler));
router.post('/', requireAuth, requireRole('PENGURUS'), asyncHandler(createJenisSampahHandler));
router.put('/:id', requireAuth, requireRole('PENGURUS'), asyncHandler(updateJenisSampahHandler));
router.delete('/:id', requireAuth, requireRole('PENGURUS'), asyncHandler(deleteJenisSampahHandler));

export default router;
