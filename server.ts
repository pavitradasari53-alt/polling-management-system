import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Request, type Response } from 'express';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const PY_HOST = '127.0.0.1';
const PY_PORT = Number(process.env.POLL_PY_PORT) || 5055;
const IS_PROD = process.env.NODE_ENV === 'production';

let pythonProc: ChildProcess | null = null;
let isShuttingDown = false;

function waitForPython(retries = 40): Promise<void> {
  return new Promise((resolve, reject) => {
    const attempt = (left: number) => {
      const req = http.request(
        { hostname: PY_HOST, port: PY_PORT, path: '/api/health', method: 'GET', timeout: 1000 },
        (res) => {
          res.resume();
          if (res.statusCode && res.statusCode < 500) {
            resolve();
          } else if (left > 0) {
            setTimeout(() => attempt(left - 1), 150);
          } else {
            reject(new Error('Python polling API returned unexpected status.'));
          }
        },
      );
      req.on('error', () => {
        if (left > 0) {
          setTimeout(() => attempt(left - 1), 150);
        } else {
          reject(new Error('Timed out waiting for Python polling API.'));
        }
      });
      req.end();
    };
    attempt(retries);
  });
}

function startPythonBackend(): void {
  const scriptPath = path.resolve(__dirname, 'python_backend', 'poll_server.py');
  const pythonBin = process.env.PYTHON_BIN || 'python3';

  pythonProc = spawn(pythonBin, [scriptPath, '--host', PY_HOST, '--port', String(PY_PORT)], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env },
  });

  pythonProc.stdout?.on('data', (chunk) => {
    process.stdout.write(chunk);
  });

  pythonProc.stderr?.on('data', (chunk) => {
    process.stderr.write(chunk);
  });

  pythonProc.on('exit', (code) => {
    if (!isShuttingDown) {
      console.error(`Python backend exited unexpectedly (code ${code ?? 'unknown'}).`);
    }
  });
}

function proxyToPython(req: Request, res: Response): void {
  const targetPath = req.originalUrl;
  const headers: http.OutgoingHttpHeaders = { ...req.headers };
  headers.host = `${PY_HOST}:${PY_PORT}`;

  const proxyReq = http.request(
    {
      hostname: PY_HOST,
      port: PY_PORT,
      path: targetPath,
      method: req.method,
      headers,
    },
    (proxyRes) => {
      res.status(proxyRes.statusCode || 502);
      for (const [key, value] of Object.entries(proxyRes.headers)) {
        if (value !== undefined && key.toLowerCase() !== 'transfer-encoding') {
          res.setHeader(key, value);
        }
      }
      proxyRes.pipe(res);
    },
  );

  proxyReq.on('error', (err) => {
    console.error(`Proxy error for ${targetPath}:`, err.message);
    if (!res.headersSent) {
      res.status(502).json({ error: 'Python polling backend is unavailable.' });
    }
  });

  req.pipe(proxyReq);
}

async function startServer() {
  startPythonBackend();
  await waitForPython();

  const app = express();
  app.disable('x-powered-by');

  // Stream /api/* directly to the Python 3 SQLite service
  app.use('/api', proxyToPython);

  const distDir = path.resolve(__dirname, 'dist');
  const hasDist = fs.existsSync(path.join(distDir, 'index.html'));

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (hasDist) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    app.get('*', (_req, res) => {
      res.status(500).send('Production build missing. Run npm run build.');
    });
  }

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`PollDesk running at http://localhost:${PORT} (API proxied to Python on :${PY_PORT})`);
  });

  const cleanup = () => {
    isShuttingDown = true;
    httpServer.close();
    if (pythonProc && !pythonProc.killed) {
      pythonProc.kill('SIGTERM');
    }
    process.exit(0);
  };

  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);
}

startServer().catch((err) => {
  console.error('Failed to start PollDesk:', err);
  if (pythonProc && !pythonProc.killed) {
    pythonProc.kill('SIGTERM');
  }
  process.exit(1);
});
