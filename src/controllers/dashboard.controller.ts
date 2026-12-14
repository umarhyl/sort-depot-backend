import { Request, Response } from 'express';
import { getDashboardSummary } from '../services/dashboard.service';
import { SetoranListQuery } from '../lib/setoranFilter';

export async function getDashboardSummaryHandler(req: Request, res: Response): Promise<void> {
  const scopedWargaId =
    req.user?.role === 'WARGA' ? (req.user.wargaId ?? -1) : undefined;
  const data = await getDashboardSummary(req.query as SetoranListQuery, scopedWargaId);
  res.json({ data });
}
