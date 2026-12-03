import { Router } from 'express';
import { asyncHandler } from '../lib/request';
import {
  createSetoranHandler,
  deleteSetoranHandler,
  getSetoranDetailHandler,
  updateSetoranHandler,
} from '../controllers/setoran.controller';

const router = Router();

// BE-04 akan menambahkan router.get('/', ...) di file ini
router.get('/:id', asyncHandler(getSetoranDetailHandler));
router.post('/', asyncHandler(createSetoranHandler));
router.put('/:id', asyncHandler(updateSetoranHandler));
router.delete('/:id', asyncHandler(deleteSetoranHandler));

export default router;
