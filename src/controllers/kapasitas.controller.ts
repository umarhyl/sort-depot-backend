import { Request, Response } from 'express';
import { parsePositiveInt } from '../lib/request';
import { angkutKapasitas } from '../services/kapasitasAngkut.service';

export async function angkutKapasitasHandler(req: Request, res: Response): Promise<void> {
  const id = parsePositiveInt(req.params.id, 'id');
  const data = await angkutKapasitas(id, req.body?.beratAngkutKg);
  res.json({ data });
}
