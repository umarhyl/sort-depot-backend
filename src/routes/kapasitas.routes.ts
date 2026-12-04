import { Router } from 'express';
import { asyncHandler } from '../lib/request';
import {
  angkutKapasitasHandler,
  createKapasitasHandler,
  listKapasitasHandler,
  updateKapasitasHandler,
} from '../controllers/kapasitas.controller';

const router = Router();

router.get('/', asyncHandler(listKapasitasHandler));
router.post('/', asyncHandler(createKapasitasHandler));
router.post('/:id/angkut', asyncHandler(angkutKapasitasHandler));
router.put('/:id', asyncHandler(updateKapasitasHandler));

export default router;
