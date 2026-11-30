import request from 'supertest';
import app from '../app.js';

// Уникальный e-mail: тесты можно запускать сколько угодно раз без 409
export function uniqueEmail(prefix = 'user') {
  return `${prefix}${Date.now()}${Math.floor(Math.random() * 1000)}@test.kz`;
}

// Регистрирует нового покупателя и возвращает его токен
export async function getUserToken() {
  const res = await request(app)
    .post('/api/auth/register')
    .send({ name: 'Тестовый покупатель', email: uniqueEmail(), password: 'qwerty123' });
  return res.body.token;
}

// Входит администратором (данные из .env.test) и возвращает токен
export async function getAdminToken() {
  const res = await request(app)
    .post('/api/auth/login')
    .send({ email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD });
  return res.body.token;
}

// ---- помощники для тестов заказов (ЛР13) ----
// TRUNCATE здесь не используем: другие тесты опираются на админа и товары из db:init.
// Вместо этого каждый тест создаёт СВОИ уникальные записи.
import { pool } from '../db/pool.js';

// Новый покупатель: { id, token }
export async function createBuyer() {
  const res = await request(app)
    .post('/api/auth/register')
    .send({ name: 'Покупатель', email: uniqueEmail('buyer'), password: 'qwerty123' });
  return { id: res.body.user.id, token: res.body.token };
}

// Новый товар с нужным остатком (напрямую в базу): возвращает id
export async function createProduct({ name = 'Тест-товар', price = 3500, stock = 10 } = {}) {
  const { rows } = await pool.query(
    `INSERT INTO products (name, category, price, stock)
     VALUES ($1, 'Тест', $2, $3) RETURNING id`,
    [`${name} ${Date.now()}${Math.floor(Math.random() * 1000)}`, price, stock],
  );
  return rows[0].id;
}

export const stockOf = async (id) =>
  (await pool.query('SELECT stock FROM products WHERE id = $1', [id])).rows[0].stock;

export const purchasesOf = async (buyerId) =>
  Number((await pool.query('SELECT count(*) FROM purchases WHERE buyer_id = $1', [buyerId])).rows[0].count);
