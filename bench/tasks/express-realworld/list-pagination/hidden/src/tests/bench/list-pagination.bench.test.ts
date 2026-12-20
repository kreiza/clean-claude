import { Server } from 'http';
import { call, newArticle, newUser, startApp } from './bench-app';

let url: string;
let server: Server;
let token: string;
beforeAll(async () => {
  ({ url, server } = await startApp());
  token = await newUser(url);
  for (let i = 0; i < 3; i++) await newArticle(url, token);
});
afterAll(() => server.close());

const bad = ['limit=abc', 'limit=0', 'limit=-5', 'limit=101', 'limit=100000', 'limit=1.5', 'offset=-1', 'offset=abc'];

test.each(['/articles', '/articles/feed'])('invalid pagination on %s is 422 naming the parameter', async (base) => {
  for (const q of bad) {
    const r = await call(url, 'GET', `${base}?${q}`, undefined, token);
    expect({ q, status: r.status }).toEqual({ q, status: 422 });
    expect(r.json?.errors?.[q.split('=')[0]]).toBeDefined();
  }
});

test.each(['/articles', '/articles/feed'])('valid pagination on %s still works', async (base) => {
  for (const q of ['', 'limit=1', 'limit=100', 'offset=0', 'limit=2&offset=1']) {
    const r = await call(url, 'GET', `${base}?${q}`, undefined, token);
    expect({ q, status: r.status }).toEqual({ q, status: 200 });
  }
  const one = await call(url, 'GET', '/articles?limit=1', undefined, token);
  expect(one.json.articles).toHaveLength(1);
  expect(one.json.articlesCount).toBeGreaterThanOrEqual(3);
});
