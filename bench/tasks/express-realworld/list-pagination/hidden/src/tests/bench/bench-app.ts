// Shared by the hidden tests: the app as main.ts builds it, without listen(), plus API helpers.
import express from 'express';
import * as bodyParser from 'body-parser';
import { AddressInfo } from 'net';
import { Server } from 'http';
import routes from '../../app/routes/routes';

export async function startApp(): Promise<{ url: string; server: Server }> {
  const app = express();
  app.use(bodyParser.json());
  app.use(routes);
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err && err.name === 'UnauthorizedError') return res.status(401).json({ status: 'error' });
    if (err && err.errorCode) return res.status(err.errorCode).json(err.message);
    return res.status(500).json(err?.message);
  });
  const server = await new Promise<Server>((r) => { const s = app.listen(0, () => r(s)); });
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`, server };
}

export async function call(url: string, method: string, path: string, body?: unknown, token?: string) {
  const res = await fetch(url + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Token ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, json, text };
}

const uid = () => `${Date.now()}${Math.floor(Math.random() * 1e6)}`;

export async function newUser(url: string): Promise<string> {
  const n = uid();
  const r = await call(url, 'POST', '/users', { user: { email: `u${n}@example.com`, username: `u${n}`, password: 'secret123' } });
  if (r.status !== 201) throw new Error(`register failed: ${r.status} ${r.text}`);
  return r.json.user.token;
}

export async function newArticle(url: string, token: string): Promise<string> {
  const r = await call(url, 'POST', '/articles', { article: { title: `T ${uid()}`, description: 'd', body: 'b', tagList: [] } }, token);
  if (r.status !== 201 && r.status !== 200) throw new Error(`article failed: ${r.status} ${r.text}`);
  return r.json.article.slug;
}
