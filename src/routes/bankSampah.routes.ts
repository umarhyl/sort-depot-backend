import { Router } from 'express';
import { asyncHandler } from '../lib/request';
import {
  createBankSampahHandler,
  deleteBankSampahHandler,
  listBankSampahHandler,
  updateBankSampahHandler,
} from '../controllers/bankSampah.controller';

const router = Router();

router.get('/', asyncHandler(listBankSampahHandler));
router.post('/', asyncHandler(createBankSampahHandler));
router.put('/:id', asyncHandler(updateBankSampahHandler));
router.delete('/:id', asyncHandler(deleteBankSampahHandler));

export default router;
