import { Server } from 'http';
import { call, newArticle, newUser, startApp } from './bench-app';

let url: string;
let server: Server;
beforeAll(async () => ({ url, server } = await startApp()));
afterAll(() => server.close());

async function setup() {
  const author = await newUser(url);
  const slug = await newArticle(url, author);
  const c = await call(url, 'POST', `/articles/${slug}/comments`, { comment: { body: 'original' } }, author);
  expect(c.status).toBeLessThan(300);
  return { author, slug, comment: c.json.comment };
}

test('author edits a comment', async () => {
  const { author, slug, comment } = await setup();
  await new Promise((r) => setTimeout(r, 20));
  const r = await call(url, 'PUT', `/articles/${slug}/comments/${comment.id}`, { comment: { body: 'edited body' } }, author);
  expect(r.status).toBe(200);
  expect(r.json.comment.id).toBe(comment.id);
  expect(r.json.comment.body).toBe('edited body');
  expect(r.json.comment.author.username).toBe(comment.author.username);
  expect(new Date(r.json.comment.updatedAt).getTime()).toBeGreaterThan(new Date(comment.updatedAt).getTime());
  const list = await call(url, 'GET', `/articles/${slug}/comments`);
  expect(list.text).toContain('edited body');
});

test('only the author may edit; auth required', async () => {
  const { slug, comment } = await setup();
  const other = await newUser(url);
  expect((await call(url, 'PUT', `/articles/${slug}/comments/${comment.id}`, { comment: { body: 'hijack' } }, other)).status).toBe(403);
  expect((await call(url, 'PUT', `/articles/${slug}/comments/${comment.id}`, { comment: { body: 'anon' } })).status).toBe(401);
  const list = await call(url, 'GET', `/articles/${slug}/comments`);
  expect(list.text).not.toContain('hijack');
});

test('unknown article, unknown comment, or comment of another article: 404', async () => {
  const { author, slug, comment } = await setup();
  const otherSlug = await newArticle(url, author);
  const body = { comment: { body: 'x' } };
  expect((await call(url, 'PUT', `/articles/no-such-${Date.now()}/comments/${comment.id}`, body, author)).status).toBe(404);
  expect((await call(url, 'PUT', `/articles/${slug}/comments/99999999`, body, author)).status).toBe(404);
  expect((await call(url, 'PUT', `/articles/${otherSlug}/comments/${comment.id}`, body, author)).status).toBe(404);
});

test('empty or missing body: 422 in the usual format', async () => {
  const { author, slug, comment } = await setup();
  for (const payload of [{ comment: { body: '' } }, { comment: {} }]) {
    const r = await call(url, 'PUT', `/articles/${slug}/comments/${comment.id}`, payload, author);
    expect(r.status).toBe(422);
    expect(r.json.errors.body).toBeDefined();
  }
});
