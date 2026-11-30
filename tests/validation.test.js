import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import app from '../app.js';
import { pool } from '../db/pool.js';
import { uniqueEmail, getAdminToken } from './helpers.js';

const validProduct = { name: 'Мёд липовый', category: 'Мёд', price: 3500, unit: 'кг' };

describe('Валидация: регистрация и вход', () => {
  it('некорректный e-mail — 400, поле email в details', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Тест', email: 'не-почта', password: 'qwerty123' });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Ошибка валидации');
    expect(res.body.details.map((d) => d.field)).toContain('email');
  });

  it('пароль из 7 символов — 400, поле password в details', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Тест', email: uniqueEmail(), password: '1234567' });

    expect(res.status).toBe(400);
    expect(res.body.details.map((d) => d.field)).toContain('password');
  });

  it('пароль длиннее 72 символов — 400 (защита от «тяжёлого» хэширования)', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Тест', email: uniqueEmail(), password: 'a'.repeat(200) });

    expect(res.status).toBe(400);
  });

  it('role: admin в теле регистрации игнорируется, и в БД тоже user', async () => {
    const email = uniqueEmail('role');
    const res = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Хакер', email, password: 'qwerty123', role: 'admin' });

    expect(res.status).toBe(201);
    expect(res.body.user.role).toBe('user');

    // проверяем саму базу, а не только ответ сервера
    const { rows } = await pool.query('SELECT role FROM users WHERE email = $1', [email]);
    expect(rows[0].role).toBe('user');
  });

  it('вход без пароля — 400', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'a@a.kz' });
    expect(res.status).toBe(400);
    expect(res.body.details.map((d) => d.field)).toContain('password');
  });
});

describe('Валидация: товары', () => {
  let adminToken;
  beforeAll(async () => {
    adminToken = await getAdminToken();
  });

  const post = (body) =>
    request(app).post('/api/products').set('Authorization', `Bearer ${adminToken}`).send(body);

  it('отрицательная цена (-500) — 400, поле price', async () => {
    const res = await post({ ...validProduct, price: -500 });
    expect(res.status).toBe(400);
    expect(res.body.details.map((d) => d.field)).toContain('price');
  });

  it('цена не числом — 400', async () => {
    const res = await post({ ...validProduct, price: 'много' });
    expect(res.status).toBe(400);
  });

  it('название из 10 000 символов — 400 (или 413, если тело больше лимита)', async () => {
    const res = await post({ ...validProduct, name: 'x'.repeat(10_000) });
    expect([400, 413]).toContain(res.status);
  });

  it('название длиной 201 символ — 400', async () => {
    const res = await post({ ...validProduct, name: 'x'.repeat(201) });
    expect(res.status).toBe(400);
  });

  it('цена строкой "3500" принимается (coerce) — 201, в ответе число', async () => {
    const res = await post({ ...validProduct, price: '3500' });
    expect(res.status).toBe(201);
    expect(res.body.price).toBe(3500);
    await request(app).delete(`/api/products/${res.body.id}`).set('Authorization', `Bearer ${adminToken}`);
  });

  it('лишние поля не попадают в базу (id, created_at из тела игнорируются)', async () => {
    const res = await post({ ...validProduct, id: 1, created_at: '2000-01-01' });
    expect(res.status).toBe(201);
    expect(res.body.id).not.toBe(1);
    expect(res.body.created_at).not.toMatch(/^2000/);
    await request(app).delete(`/api/products/${res.body.id}`).set('Authorization', `Bearer ${adminToken}`);
  });

  it('PUT с пустым телом {} — 400', async () => {
    const res = await request(app)
      .put('/api/products/1')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(res.status).toBe(400);
  });
});

describe('Валидация: заявки и параметры URL', () => {
  it('заявка с некорректным e-mail — 400', async () => {
    const res = await request(app)
      .post('/api/orders')
      .send({ name: 'Ферма', email: 'без-собаки', quantity: 50 });
    expect(res.status).toBe(400);
    expect(res.body.details.map((d) => d.field)).toContain('email');
  });

  it('заявка с количеством строкой "50" принимается — 201', async () => {
    const res = await request(app)
      .post('/api/orders')
      .send({ name: 'Ферма', email: 'ferma@test.kz', quantity: '50' });
    expect(res.status).toBe(201);
  });

  it('PATCH заявки с неизвестным статусом — 400', async () => {
    const adminToken = await getAdminToken();
    const res = await request(app)
      .patch('/api/orders/1')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'взломано' });
    expect(res.status).toBe(400);
  });

  it.each(['abc', '-1', '0', '1.5'])('GET /api/products/%s — 400, а не 500', async (id) => {
    const res = await request(app).get(`/api/products/${id}`);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Некорректный id');
  });
});

describe('Ограничения запроса и заголовки безопасности', () => {
  it('тело больше 10 КБ — 413', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'a@a.kz', password: 'x'.repeat(20_000) });
    expect(res.status).toBe(413);
  });

  it('битый JSON — 400, а не 500', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email": ');
    expect(res.status).toBe(400);
  });

  it('helmet: нет X-Powered-By, есть X-Content-Type-Options', async () => {
    const res = await request(app).get('/api/products');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('CORS: разрешённый origin получает заголовок, чужой — нет', async () => {
    const allowed = process.env.CORS_ORIGIN.split(',')[0].trim();
    const ok = await request(app).get('/api/products').set('Origin', allowed);
    expect(ok.headers['access-control-allow-origin']).toBe(allowed);

    const evil = await request(app).get('/api/products').set('Origin', 'https://evil.example');
    expect(evil.headers['access-control-allow-origin']).toBeUndefined();
  });
});
