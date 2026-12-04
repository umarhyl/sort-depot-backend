import { Request, Response } from 'express';
import { getDashboardSummary } from '../services/dashboard.service';
import { SetoranListQuery } from '../lib/setoranFilter';

export async function getDashboardSummaryHandler(req: Request, res: Response): Promise<void> {
  const data = await getDashboardSummary(req.query as SetoranListQuery);
  res.json({ data });
}
