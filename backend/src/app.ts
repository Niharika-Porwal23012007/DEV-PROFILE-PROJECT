import express from 'express';
import cors from 'cors';
import { authRouter } from './routes/authRoutes';
import { syncRouter } from './routes/syncRoutes';
import { sessionRouter } from './routes/sessionRoutes';
import { dashboardRouter } from './routes/dashboardRoutes';
import { reviewRouter } from './routes/reviewRoutes';
import { plannerRouter } from './routes/plannerRoutes';
import { draftRouter } from './routes/draftRoutes';
import { portfolioRouter } from './routes/portfolioRoutes';
import { userRouter } from './routes/userRoutes';
import { errorHandler } from './middleware/errorHandler';
import path from 'path';
import fs from 'fs';
import { config } from './config';

export const app = express();

const allowedOrigins = new Set([
  config.frontendUrl.replace(/\/$/, ''),
  'http://localhost:3000',
  'http://localhost:5173'
]);

app.use(cors({
  origin(origin, callback) {
    // Allow same-origin / non-browser requests (e.g. VS Code extension, curl)
    if (!origin) return callback(null, true);
    const clean = origin.replace(/\/$/, '');
    if (allowedOrigins.has(clean) || /^https:\/\/[a-z0-9-]+\.run\.app$/i.test(clean)) {
      return callback(null, true);
    }
    return callback(null, false);
  },
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Cron-Secret'],
  credentials: true
}));

app.use(express.json({ limit: '10mb' }));

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'DevProfile Backend API', timestamp: new Date().toISOString() });
});

// API Routes (matching Section 4 Specification)
app.use('/api', authRouter);
app.use('/api', syncRouter);
app.use('/api', sessionRouter);
app.use('/api', dashboardRouter);
app.use('/api', reviewRouter);
app.use('/api', plannerRouter);
app.use('/api', draftRouter);
app.use('/api', portfolioRouter);
app.use('/api', userRouter);

// Download prebuilt VS Code extension (.vsix)
app.get('/download-extension', (req, res, next) => {
  const distVsix = path.resolve(__dirname, '../../frontend/dist/devprofile-vscode-1.0.0.vsix');
  const publicVsix = path.resolve(__dirname, '../../frontend/public/devprofile-vscode-1.0.0.vsix');
  const vsixPath = fs.existsSync(distVsix) ? distVsix : fs.existsSync(publicVsix) ? publicVsix : null;
  if (vsixPath) {
    return res.download(vsixPath, 'devprofile-vscode-1.0.0.vsix');
  }
  return next();
});

// Serve Frontend Static Build
const frontendDist = path.resolve(__dirname, '../../frontend/dist');
if (fs.existsSync(frontendDist)) {
  app.get('/download-test-report', (req, res, next) => {
    const pdfPath = path.join(frontendDist, 'DevProfile-Test-Report.pdf');
    if (fs.existsSync(pdfPath)) {
      return res.download(pdfPath, 'DevProfile-Test-Report.pdf');
    }
    return next();
  });
  app.use(express.static(frontendDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) {
      return next();
    }
    res.sendFile(path.join(frontendDist, 'index.html'));
  });
}

// Standard Error Handler
app.use(errorHandler);
