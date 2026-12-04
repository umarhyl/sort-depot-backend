import { Router } from 'express';
import { asyncHandler } from '../lib/request';
import { angkutKapasitasHandler } from '../controllers/kapasitas.controller';

const router = Router();

// BE-07 akan menambahkan GET /, POST /, PUT /:id di file ini
router.post('/:id/angkut', asyncHandler(angkutKapasitasHandler));

export default router;
