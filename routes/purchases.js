// routes/purchases.js — заказы из корзины (ЛР13).
// Таблица orders у нас уже занята заявками с формы сайта, поэтому заказы — purchases.
import { Router } from 'express';
import { pool } from '../db/pool.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validate, idParam } from '../middleware/validate.js';
import { purchaseSchema } from '../validation/schemas.js';

const router = Router();

// POST /api/purchases — оформить заказ (одна транзакция: всё или ничего)
router.post('/', requireAuth, validate(purchaseSchema), async (req, res, next) => {
  // одинаковые товары складываем: [{id 1, 2 шт}, {id 1, 3 шт}] -> {id 1: 5 шт}
  const wanted = new Map();
  for (const { productId, quantity } of req.body.items) {
    wanted.set(productId, (wanted.get(productId) || 0) + quantity);
  }
  const ids = [...wanted.keys()];

  const client = await pool.connect(); // транзакция живёт в ОДНОМ соединении
  try {
    await client.query('BEGIN');

    // FOR UPDATE блокирует строки этих товаров до COMMIT: второй заказ на тот же товар подождёт.
    // ORDER BY id — все транзакции блокируют строки в одном порядке, взаимной блокировки не будет.
    const { rows: products } = await client.query(
      'SELECT id, name, price, stock FROM products WHERE id = ANY($1::int[]) ORDER BY id FOR UPDATE',
      [ids],
    );

    if (products.length !== ids.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Товар не найден' });
    }

    const shortage = products
      .filter((p) => p.stock < wanted.get(p.id))
      .map((p) => ({
        productId: p.id,
        name: p.name,
        available: p.stock,
        message: `${p.name}: в наличии ${p.stock} шт.`,
      }));
    if (shortage.length > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Недостаточно товара', details: shortage });
    }

    // цену берём из базы, а не из запроса: клиенту верить нельзя (ЛР11)
    const total = products.reduce((sum, p) => sum + p.price * wanted.get(p.id), 0);
    if (total <= 0 || total > 1_000_000_000) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Некорректная сумма заказа' });
    }

    const { rows: [purchase] } = await client.query(
      'INSERT INTO purchases (buyer_id, total, address) VALUES ($1, $2, $3) RETURNING id, status, total, created_at',
      [req.user.id, total, req.body.address],
    );

    for (const p of products) {
      const quantity = wanted.get(p.id);
      await client.query(
        'INSERT INTO purchase_items (purchase_id, product_id, quantity, price) VALUES ($1, $2, $3, $4)',
        [purchase.id, p.id, quantity, p.price],
      );
      await client.query('UPDATE products SET stock = stock - $1 WHERE id = $2', [quantity, p.id]);
    }

    await client.query('COMMIT');
    res.status(201).json({
      ...purchase,
      items: products.map((p) => ({
        productId: p.id,
        name: p.name,
        quantity: wanted.get(p.id),
        price: p.price,
      })),
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release(); // вернуть соединение в пул — иначе через 10 заказов сервер «зависнет»
  }
});

// GET /api/purchases/my — заказы текущего пользователя
router.get('/my', requireAuth, async (req, res) => {
  const { rows } = await pool.query(
    `SELECT o.id, o.status, o.total, o.address, o.created_at,
            json_agg(json_build_object('productId', i.product_id, 'name', p.name,
                                       'quantity', i.quantity, 'price', i.price)
                     ORDER BY p.name) AS items
     FROM purchases o
     JOIN purchase_items i ON i.purchase_id = o.id
     JOIN products p ON p.id = i.product_id
     WHERE o.buyer_id = $1
     GROUP BY o.id
     ORDER BY o.created_at DESC, o.id DESC`,
    [req.user.id],
  );
  res.json(rows);
});

// GET /api/purchases/incoming — администратор (он же «фермер» магазина) видит позиции всех заказов.
// Покупатель показан только по имени: e-mail и пароль наружу не отдаём
router.get('/incoming', requireAuth, requireRole('admin'), async (req, res) => {
  const { rows } = await pool.query(
    `SELECT o.id AS "purchaseId", o.status, o.created_at, o.address,
            u.name AS "buyerName", p.name AS product, i.quantity, i.price
     FROM purchase_items i
     JOIN products p ON p.id = i.product_id
     JOIN purchases o ON o.id = i.purchase_id
     JOIN users u ON u.id = o.buyer_id
     ORDER BY o.created_at DESC, o.id DESC, p.name`,
  );
  res.json(rows);
});

// POST /api/purchases/:id/cancel — отменить свой новый заказ и вернуть остатки (тоже в транзакции)
router.post('/:id/cancel', requireAuth, idParam, async (req, res, next) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows } = await client.query(
      'SELECT id, status FROM purchases WHERE id = $1 AND buyer_id = $2 FOR UPDATE',
      [req.params.id, req.user.id],
    );
    // чужой заказ неотличим от несуществующего: 404, а не 403 (не подсказываем, что он есть)
    if (rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Заказ не найден' });
    }
    if (rows[0].status !== 'new') {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Заказ уже нельзя отменить' });
    }

    // вернуть остатки одним запросом
    await client.query(
      `UPDATE products p SET stock = p.stock + i.quantity
       FROM purchase_items i
       WHERE i.purchase_id = $1 AND p.id = i.product_id`,
      [req.params.id],
    );
    await client.query("UPDATE purchases SET status = 'cancelled' WHERE id = $1", [req.params.id]);

    await client.query('COMMIT');
    res.json({ id: req.params.id, status: 'cancelled' });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
});

export default router;
