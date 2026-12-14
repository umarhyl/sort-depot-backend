import 'dotenv/config';
import express, { Request, Response } from 'express';
import cors from 'cors';
import prisma from './lib/prisma';
import { getAuthSecret } from './lib/auth';
import { errorHandler } from './middleware/errorHandler';
import authRoutes from './routes/auth.routes';
import setoranRoutes from './routes/setoran.routes';
import wargaRoutes from './routes/warga.routes';
import bankSampahRoutes from './routes/bankSampah.routes';
import jenisSampahRoutes from './routes/jenisSampah.routes';
import optionsRoutes from './routes/options.routes';
import dashboardRoutes from './routes/dashboard.routes';
import kapasitasRoutes from './routes/kapasitas.routes';

getAuthSecret();
const app = express();
const PORT = Number(process.env.PORT) || 3000;

const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: allowedOrigins.length === 1 ? allowedOrigins[0] : allowedOrigins,
    credentials: true,
  })
);
app.use(express.json());

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    data: {
      service: 'sort-depot-backend',
      status: 'ok',
    },
  });
});

app.get('/api/health/db', async (_req: Request, res: Response) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({
      data: {
        service: 'sort-depot-backend',
        database: 'connected',
      },
    });
  } catch {
    res.status(503).json({
      error: {
        code: 'DATABASE_UNAVAILABLE',
        message: 'Koneksi database PostgreSQL/Neon belum terhubung.',
        details: [],
      },
    });
  }
});

// Daftarkan route bisnis di sini:
app.use('/api/auth', authRoutes);
app.use('/api/setoran', setoranRoutes);
app.use('/api/warga', wargaRoutes);
app.use('/api/bank-sampah', bankSampahRoutes);
app.use('/api/jenis-sampah', jenisSampahRoutes);
app.use('/api/options', optionsRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/kapasitas', kapasitasRoutes);

app.use((req: Request, res: Response) => {
  res.status(404).json({
    error: {
      code: 'ROUTE_NOT_FOUND',
      message: `Endpoint ${req.method} ${req.originalUrl} tidak ditemukan.`,
      details: [],
    },
  });
});

app.use(errorHandler);

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Sort Depot API berjalan di http://localhost:${PORT}`);
  });
}

export default app;
