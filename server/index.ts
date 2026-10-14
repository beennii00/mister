// Servidor único: API de narrativa + cliente (Vite en desarrollo, dist/ en producción).
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

try { process.loadEnvFile(); } catch { /* .env es opcional */ }

const { createApp } = await import('./app');
const { aiStatus } = await import('./ai');
const { limitsFromEnv } = await import('./limits');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const prod = process.argv.includes('--prod');
const port = Number(process.env.PORT) || 5173;
const app = createApp();

if (prod) {
  const dist = path.join(root, 'dist');
  app.use(express.static(dist));
  app.use((_req, res) => res.sendFile(path.join(dist, 'index.html')));
} else {
  const { createServer } = await import('vite');
  const vite = await createServer({ root, server: { middlewareMode: true }, appType: 'spa' });
  app.use(vite.middlewares);
}

app.listen(port, () => {
  const s = aiStatus();
  const l = limitsFromEnv();
  console.log(`\n  MÍSTER listo en http://localhost:${port}`);
  console.log(s.ai
    ? `  Narrativa IA activa (${s.model}) · límites: ${l.ipPerHour}/h por IP, ${l.careerPerDay}/día por partida, ${l.globalPerDay}/día en total\n`
    : '  Narrativa IA desactivada: se usa el narrador local (define ANTHROPIC_API_KEY en .env para activarla)\n');
});
