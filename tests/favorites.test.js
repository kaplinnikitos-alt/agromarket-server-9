import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../app.js';
import { pool } from '../db/pool.js';
import { createBuyer, createProduct } from './helpers.js';

const auth = (token) => ({ Authorization: `Bearer ${token}` });
const list = (token) => request(app).get('/api/favorites').set(auth(token));
const add = (token, id) => request(app).post(`/api/favorites/${id}`).set(auth(token));
const remove = (token, id) => request(app).delete(`/api/favorites/${id}`).set(auth(token));

const countOf = async (userId, productId) =>
  Number((await pool.query(
    'SELECT count(*) FROM favorites WHERE user_id = $1 AND product_id = $2',
    [userId, productId],
  )).rows[0].count);

let anna;    // { id, token }
let boris;
let honey;   // id товара
let potato;

beforeEach(async () => {
  anna = await createBuyer();
  boris = await createBuyer();
  honey = await createProduct({ name: 'Мёд', price: 3500, stock: 10 });
  potato = await createProduct({ name: 'Картофель', price: 250, stock: 0 });
});

describe('доступ: без входа избранного нет', () => {
  it.each([
    ['GET', '/api/favorites'],
    ['POST', '/api/favorites/1'],
    ['DELETE', '/api/favorites/1'],
  ])('%s %s без токена — 401', async (method, url) => {
    const res = await request(app)[method.toLowerCase()](url);
    expect(res.status).toBe(401);
  });
});

describe('POST /api/favorites/:id', () => {
  it('добавляет товар: 201, и он виден в списке со всеми полями для карточки', async () => {
    const res = await add(anna.token, honey);
    expect(res.status).toBe(201);

    const fav = await list(anna.token);
    expect(fav.status).toBe(200);
    expect(fav.body).toHaveLength(1);
    expect(fav.body[0]).toMatchObject({ id: honey, price: 3500, stock: 10 });
    expect(fav.body[0]).toHaveProperty('name');
    expect(fav.body[0]).toHaveProperty('addedAt');
  });

  it('повторное добавление — 409, в базе всё равно одна строка', async () => {
    await add(anna.token, honey);
    const res = await add(anna.token, honey);
    expect(res.status).toBe(409);
    expect(await countOf(anna.id, honey)).toBe(1);
  });

  it('два одновременных запроса: один 201, второй 409, а не 500', async () => {
    const [a, b] = await Promise.all([add(anna.token, honey), add(anna.token, honey)]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    expect(await countOf(anna.id, honey)).toBe(1);
  });

  it('товара нет — 404', async () => {
    const res = await add(anna.token, 2147483647);
    expect(res.status).toBe(404);
  });

  it.each(['abc', '0', '-5', '1.5'])('неверный id «%s» — 400, база не затронута', async (bad) => {
    const res = await add(anna.token, bad);
    expect(res.status).toBe(400);
  });

  it('товар без остатка тоже можно сохранить (избранное — не корзина)', async () => {
    const res = await add(anna.token, potato);
    expect(res.status).toBe(201);
  });
});

describe('GET /api/favorites', () => {
  it('пока ничего не добавлено — пустой массив', async () => {
    const res = await list(anna.token);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it('сначала идут добавленные позже', async () => {
    await add(anna.token, honey);
    await add(anna.token, potato);
    const res = await list(anna.token);
    expect(res.body.map((p) => p.id)).toEqual([potato, honey]);
  });
});

describe('DELETE /api/favorites/:id', () => {
  it('убирает товар: 204, и в списке его больше нет', async () => {
    await add(anna.token, honey);
    const res = await remove(anna.token, honey);
    expect(res.status).toBe(204);
    expect((await list(anna.token)).body).toEqual([]);
  });

  it('повторное удаление — 404', async () => {
    await add(anna.token, honey);
    await remove(anna.token, honey);
    const res = await remove(anna.token, honey);
    expect(res.status).toBe(404);
  });

  it('неверный id — 400', async () => {
    const res = await remove(anna.token, 'abc');
    expect(res.status).toBe(400);
  });
});

describe('чужое нельзя', () => {
  it('избранное Анны Борис не видит', async () => {
    await add(anna.token, honey);
    const res = await list(boris.token);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it('Борис не может убрать товар из избранного Анны: 404, у Анны всё на месте', async () => {
    await add(anna.token, honey);
    const res = await remove(boris.token, honey);
    expect(res.status).toBe(404);
    expect(await countOf(anna.id, honey)).toBe(1);
  });

  it('один товар у двух покупателей — это две независимые строки', async () => {
    await add(anna.token, honey);
    const res = await add(boris.token, honey);
    expect(res.status).toBe(201);
    await remove(boris.token, honey);
    expect(await countOf(anna.id, honey)).toBe(1);
  });
});

describe('связь с товарами (ограничения базы)', () => {
  it('удалили товар — он исчез из избранного (ON DELETE CASCADE), и список не ломается', async () => {
    await add(anna.token, honey);
    await add(anna.token, potato);
    await pool.query('DELETE FROM products WHERE id = $1', [honey]);

    const res = await list(anna.token);
    expect(res.status).toBe(200);
    expect(res.body.map((p) => p.id)).toEqual([potato]);
  });
});
