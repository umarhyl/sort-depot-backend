import { Router } from 'express';
import { asyncHandler } from '../lib/request';
import {
  createWargaHandler,
  deleteWargaHandler,
  listWargaHandler,
  updateWargaHandler,
} from '../controllers/warga.controller';

const router = Router();

router.get('/', asyncHandler(listWargaHandler));
router.post('/', asyncHandler(createWargaHandler));
router.put('/:id', asyncHandler(updateWargaHandler));
router.delete('/:id', asyncHandler(deleteWargaHandler));

export default router;
