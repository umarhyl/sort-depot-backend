import 'dotenv/config';
import express, { Request, Response } from 'express';
import cors from 'cors';
import { errorHandler } from './middleware/errorHandler';
import setoranRoutes from './routes/setoran.routes';
import wargaRoutes from './routes/warga.routes';
import bankSampahRoutes from './routes/bankSampah.routes';
import jenisSampahRoutes from './routes/jenisSampah.routes';
import optionsRoutes from './routes/options.routes';
import dashboardRoutes from './routes/dashboard.routes';
import kapasitasRoutes from './routes/kapasitas.routes';

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(
  cors({
    origin: process.env.CORS_ORIGIN || 'http://localhost:5173',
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

// Daftarkan route bisnis di sini:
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
