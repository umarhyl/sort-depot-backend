import { Router } from 'express';
import { asyncHandler } from '../lib/request';
import { requireAuth, requireRole } from '../middleware/auth';
import {
  createBankSampahHandler,
  deleteBankSampahHandler,
  listBankSampahHandler,
  updateBankSampahHandler,
} from '../controllers/bankSampah.controller';

const router = Router();

router.get('/', requireAuth, asyncHandler(listBankSampahHandler));
router.post('/', requireAuth, requireRole('PENGURUS'), asyncHandler(createBankSampahHandler));
router.put('/:id', requireAuth, requireRole('PENGURUS'), asyncHandler(updateBankSampahHandler));
router.delete('/:id', requireAuth, requireRole('PENGURUS'), asyncHandler(deleteBankSampahHandler));

export default router;
