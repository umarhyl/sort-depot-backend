import { Request, Response } from 'express';
import { parsePositiveInt, resolveAktor } from '../lib/request';
import {
  createSetoran,
  deleteSetoran,
  getSetoranById,
  updateSetoran,
} from '../services/setoran.service';

export async function getSetoranDetailHandler(req: Request, res: Response): Promise<void> {
  const id = parsePositiveInt(req.params.id, 'id');
  const data = await getSetoranById(id);
  res.json({ data });
}

export async function createSetoranHandler(req: Request, res: Response): Promise<void> {
  const aktor = resolveAktor(req, 'Warga');
  const data = await createSetoran(req.body ?? {}, aktor);
  res.status(201).json({ data });
}

export async function updateSetoranHandler(req: Request, res: Response): Promise<void> {
  const id = parsePositiveInt(req.params.id, 'id');
  const aktor = resolveAktor(req, 'Warga');
  const data = await updateSetoran(id, req.body ?? {}, aktor);
  res.json({ data });
}

export async function deleteSetoranHandler(req: Request, res: Response): Promise<void> {
  const id = parsePositiveInt(req.params.id, 'id');
  const data = await deleteSetoran(id);
  res.json({ data });
}
