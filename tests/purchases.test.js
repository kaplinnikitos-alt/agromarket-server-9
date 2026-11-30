import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../app.js';
import { pool } from '../db/pool.js';
import {
  createBuyer, createProduct, stockOf, purchasesOf, getAdminToken,
} from './helpers.js';

const address = 'Астана, ул. Женис, 62';
const auth = (token) => ({ Authorization: `Bearer ${token}` });
const buy = (token, body) => request(app).post('/api/purchases').set(auth(token)).send(body);

let buyer;
let buyer2;
let honey;   // 10 шт., 3500
let potato;  // 1 шт., 250

beforeEach(async () => {
  buyer = await createBuyer();
  buyer2 = await createBuyer();
  honey = await createProduct({ name: 'Мёд', price: 3500, stock: 10 });
  potato = await createProduct({ name: 'Картофель', price: 250, stock: 1 });
});

describe('POST /api/purchases', () => {
  it('создаёт заказ, считает сумму и уменьшает остаток', async () => {
    const res = await buy(buyer.token, { items: [{ productId: honey, quantity: 2 }], address });
    expect(res.status).toBe(201);
    expect(res.body.total).toBe(7000);
    expect(res.body.status).toBe('new');
    expect(await stockOf(honey)).toBe(8);
  });

  it('цену из запроса игнорирует — считает по базе', async () => {
    const res = await buy(buyer.token, {
      items: [{ productId: honey, quantity: 1, price: 1 }], address, total: 1,
    });
    expect(res.status).toBe(201);
    expect(res.body.total).toBe(3500);
  });

  it('одинаковые позиции складывает', async () => {
    const res = await buy(buyer.token, {
      items: [{ productId: honey, quantity: 2 }, { productId: honey, quantity: 3 }], address,
    });
    expect(res.status).toBe(201);
    expect(res.body.items).toEqual([expect.objectContaining({ productId: honey, quantity: 5 })]);
  });

  it('не хватает одного товара — 409, и НИЧЕГО не меняется (откат)', async () => {
    const res = await buy(buyer.token, {
      items: [{ productId: honey, quantity: 2 }, { productId: potato, quantity: 5 }], address,
    });
    expect(res.status).toBe(409);
    expect(res.body.details).toEqual([expect.objectContaining({ productId: potato, available: 1 })]);
    expect(await stockOf(honey)).toBe(10); // мёд не списан, хотя его хватало
    expect(await purchasesOf(buyer.id)).toBe(0);
  });

  it('пустая корзина и количество 0 — 400 с details', async () => {
    const empty = await buy(buyer.token, { items: [], address });
    expect(empty.status).toBe(400);
    expect(empty.body.details[0]).toMatchObject({ field: 'items', message: 'Корзина пуста' });

    const zero = await buy(buyer.token, { items: [{ productId: honey, quantity: 0 }], address });
    expect(zero.status).toBe(400);
  });

  it('без адреса — 400', async () => {
    const res = await buy(buyer.token, { items: [{ productId: honey, quantity: 1 }], address: '' });
    expect(res.status).toBe(400);
    expect(res.body.details.map((d) => d.field)).toContain('address');
  });

  it('несуществующий товар — 404', async () => {
    const res = await buy(buyer.token, { items: [{ productId: 999999, quantity: 1 }], address });
    expect(res.status).toBe(404);
  });

  it('без токена — 401', async () => {
    const res = await request(app)
      .post('/api/purchases')
      .send({ items: [{ productId: honey, quantity: 1 }], address });
    expect(res.status).toBe(401);
  });

  it('гонка: последний картофель покупают двое одновременно — продаётся один раз', async () => {
    // «держим» строку картофеля в отдельной транзакции, чтобы оба заказа гарантированно пришли одновременно
    const blocker = await pool.connect();
    await blocker.query('BEGIN');
    await blocker.query('SELECT id FROM products WHERE id = $1 FOR UPDATE', [potato]);

    const body = { items: [{ productId: potato, quantity: 1 }], address };
    const pending = Promise.all([buy(buyer.token, body), buy(buyer2.token, body)]);
    await new Promise((r) => setTimeout(r, 300)); // оба запроса дошли до базы и ждут
    await blocker.query('COMMIT');
    blocker.release();

    const results = await pending;
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await stockOf(potato)).toBe(0);
  });
});

describe('GET /api/purchases/my и /incoming', () => {
  it('покупатель видит только свои заказы', async () => {
    await buy(buyer.token, { items: [{ productId: honey, quantity: 1 }], address });
    await buy(buyer2.token, { items: [{ productId: honey, quantity: 3 }], address });

    const res = await request(app).get('/api/purchases/my').set(auth(buyer.token));
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].items[0]).toMatchObject({ quantity: 1, price: 3500 });
  });

  it('администратор видит заказы на товары, покупатель — 403', async () => {
    await buy(buyer.token, { items: [{ productId: honey, quantity: 1 }], address });

    const adminToken = await getAdminToken();
    const admin = await request(app).get('/api/purchases/incoming').set(auth(adminToken));
    expect(admin.status).toBe(200);
    expect(admin.body[0]).toMatchObject({ buyerName: 'Покупатель', quantity: 1 });

    const asBuyer = await request(app).get('/api/purchases/incoming').set(auth(buyer.token));
    expect(asBuyer.status).toBe(403);
  });
});

describe('POST /api/purchases/:id/cancel', () => {
  it('отмена возвращает остаток', async () => {
    const created = await buy(buyer.token, { items: [{ productId: honey, quantity: 4 }], address });
    expect(await stockOf(honey)).toBe(6);

    const res = await request(app).post(`/api/purchases/${created.body.id}/cancel`).set(auth(buyer.token));
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('cancelled');
    expect(await stockOf(honey)).toBe(10);
  });

  it('чужой заказ — 404, остаток не меняется', async () => {
    const created = await buy(buyer.token, { items: [{ productId: honey, quantity: 4 }], address });

    const res = await request(app).post(`/api/purchases/${created.body.id}/cancel`).set(auth(buyer2.token));
    expect(res.status).toBe(404);
    expect(await stockOf(honey)).toBe(6);
  });

  it('повторная отмена — 409, остаток возвращается только один раз', async () => {
    const created = await buy(buyer.token, { items: [{ productId: honey, quantity: 4 }], address });
    await request(app).post(`/api/purchases/${created.body.id}/cancel`).set(auth(buyer.token));

    const again = await request(app).post(`/api/purchases/${created.body.id}/cancel`).set(auth(buyer.token));
    expect(again.status).toBe(409);
    expect(await stockOf(honey)).toBe(10);
  });

  it('некорректный id — 400', async () => {
    const res = await request(app).post('/api/purchases/abc/cancel').set(auth(buyer.token));
    expect(res.status).toBe(400);
  });
});

describe('Остаток в товаре (stock)', () => {
  it('администратор создаёт товар с остатком, а отрицательный остаток — 400', async () => {
    const adminToken = await getAdminToken();
    const ok = await request(app).post('/api/products').set(auth(adminToken))
      .send({ name: 'Сыр', category: 'Молочное', price: 2000, stock: 7 });
    expect(ok.status).toBe(201);
    expect(ok.body.stock).toBe(7);

    const bad = await request(app).post('/api/products').set(auth(adminToken))
      .send({ name: 'Сыр', category: 'Молочное', price: 2000, stock: -1 });
    expect(bad.status).toBe(400);
    expect(bad.body.details.map((d) => d.field)).toContain('stock');
  });

  it('товар с заказами удалить нельзя — 409', async () => {
    await buy(buyer.token, { items: [{ productId: honey, quantity: 1 }], address });
    const adminToken = await getAdminToken();

    const res = await request(app).delete(`/api/products/${honey}`).set(auth(adminToken));
    expect(res.status).toBe(409);
  });
});
