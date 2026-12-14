import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { fileURLToPath } from 'node:url';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import {
  findFirmanteByName,
  getOrCreateUser,
  listFirmantes,
  type SignerAreaValue,
  upsertFirmante,
} from './src/db/firmantes.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_AREAS = new Set<SignerAreaValue>(['ALMACEN', 'QAQC', 'LOGISTICA']);

function parseSignerArea(raw: unknown): SignerAreaValue {
  if (typeof raw === 'string') {
    const upper = raw.trim().toUpperCase();
    if (ALLOWED_AREAS.has(upper as SignerAreaValue)) {
      return upper as SignerAreaValue;
    }
  }
  return 'ALMACEN';
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/firmantes', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const email = req.user!.email ?? '';
      await getOrCreateUser(uid, email).catch(() => {});
      const rows = await listFirmantes();
      res.json({ firmantes: rows });
    } catch (error: unknown) {
      console.error('Failed to fetch firmantes:', error);
      const message = error instanceof Error ? error.message : 'Failed to fetch firmantes';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/firmantes/lookup', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const email = req.user!.email ?? '';
      await getOrCreateUser(uid, email).catch(() => {});
      const nombre = typeof req.query.nombre === 'string' ? req.query.nombre : '';
      if (!nombre.trim()) {
        res.status(400).json({ error: 'El parámetro nombre es obligatorio.' });
        return;
      }
      const firmante = await findFirmanteByName(nombre);
      res.json({ firmante });
    } catch (error: unknown) {
      console.error('Failed to lookup firmante:', error);
      const message = error instanceof Error ? error.message : 'Failed to lookup firmante';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/firmantes', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const email = req.user!.email ?? '';
      await getOrCreateUser(uid, email).catch(() => {});

      const body = req.body as Record<string, unknown> | undefined;
      const rawNombre = typeof body?.nombre === 'string' ? body.nombre.trim() : '';
      const rawCargo = typeof body?.cargo === 'string' ? body.cargo.trim() : '';
      const area = parseSignerArea(body?.area);
      const firmaTipo = body?.firmaTipo === 'text' ? 'text' : 'draw';
      const firmaImagen = typeof body?.firmaImagen === 'string' ? body.firmaImagen.trim() : '';
      const firmaTexto = typeof body?.firmaTexto === 'string' ? body.firmaTexto.trim() : '';

      if (!rawNombre || rawNombre.length > 120) {
        res.status(400).json({ error: 'Nombre de firmante inválido (1 a 120 caracteres).' });
        return;
      }
      if (rawCargo.length > 120) {
        res.status(400).json({ error: 'El cargo excede los 120 caracteres.' });
        return;
      }
      if (firmaImagen.length > 500000) {
        res.status(400).json({ error: 'La imagen de firma es demasiado grande.' });
        return;
      }
      if (firmaTexto.length > 120) {
        res.status(400).json({ error: 'El texto de firma excede los 120 caracteres.' });
        return;
      }
      if (firmaTipo === 'draw' && !firmaImagen && firmaTexto === '') {
        // Permitir guardar firmante con firma vacía (por ejemplo para borrar firma predeterminada conservando nombre/cargo)
      }

      const saved = await upsertFirmante({
        nombre: rawNombre,
        cargo: rawCargo,
        area,
        firmaTipo,
        firmaImagen,
        firmaTexto,
        updatedByUid: uid,
        updatedByEmail: email,
      });

      res.json({ firmante: saved });
    } catch (error: unknown) {
      console.error('Failed to save firmante:', error);
      const message = error instanceof Error ? error.message : 'Failed to save firmante';
      res.status(500).json({ error: message });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript').send(`
const sheetsMap = new Map();

export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}

export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}

export function createHotContext() {
  const noop = () => {};
  return {
    data: {},
    accept: noop,
    acceptExports: noop,
    dispose: noop,
    prune: noop,
    invalidate: noop,
    decline: noop,
    on: noop,
    off: noop,
    send: noop,
  };
}

export function injectQuery(url) {
  return url;
}

export class ErrorOverlay extends HTMLElement {}
`);
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, ws: false, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${port}`);
  });
}

void startServer();
