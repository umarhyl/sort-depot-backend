import { Router } from 'express';
import { asyncHandler } from '../lib/request';
import {
  createSetoranHandler,
  deleteSetoranHandler,
  getSetoranDetailHandler,
  listSetoranHandler,
  updateSetoranHandler,
} from '../controllers/setoran.controller';

const router = Router();

router.get('/', asyncHandler(listSetoranHandler));
router.get('/:id', asyncHandler(getSetoranDetailHandler));
router.post('/', asyncHandler(createSetoranHandler));
router.put('/:id', asyncHandler(updateSetoranHandler));
router.delete('/:id', asyncHandler(deleteSetoranHandler));

export default router;
