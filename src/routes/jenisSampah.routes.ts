import { Router } from 'express';
import { asyncHandler } from '../lib/request';
import {
  createJenisSampahHandler,
  deleteJenisSampahHandler,
  listJenisSampahHandler,
  updateJenisSampahHandler,
} from '../controllers/jenisSampah.controller';

const router = Router();

router.get('/', asyncHandler(listJenisSampahHandler));
router.post('/', asyncHandler(createJenisSampahHandler));
router.put('/:id', asyncHandler(updateJenisSampahHandler));
router.delete('/:id', asyncHandler(deleteJenisSampahHandler));

export default router;
