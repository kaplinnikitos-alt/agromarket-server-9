// routes/favorites.js — избранные товары (ЛР14).
// Избранное всегда «моё»: user_id берём из токена, а не из адреса или тела запроса,
// поэтому подставить чужой id в принципе некуда.
import { Router } from 'express';
import { pool } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { idParam } from '../middleware/validate.js';

const router = Router();

router.use(requireAuth); // все маршруты — только для вошедших

// GET /api/favorites — мои избранные товары, сначала добавленные недавно
router.get('/', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT p.id, p.name, p.category, p.price, p.unit, p.image, p.stock,
            f.created_at AS "addedAt"
     FROM favorites f
     JOIN products p ON p.id = f.product_id
     WHERE f.user_id = $1
     ORDER BY f.created_at DESC, p.id DESC`,
    [req.user.id],
  );
  res.json(rows);
});

// POST /api/favorites/:id — добавить товар в избранное (:id — id товара)
router.post('/:id', idParam, async (req, res, next) => {
  try {
    await pool.query(
      'INSERT INTO favorites (user_id, product_id) VALUES ($1, $2)',
      [req.user.id, req.params.id],
    );
    res.status(201).json({ productId: req.params.id });
  } catch (err) {
    // 23505 unique_violation: товар уже в избранном. Проверка SELECT-ом перед INSERT
    // ненадёжна (два запроса одновременно пройдут её оба), а PRIMARY KEY в базе срабатывает всегда
    if (err.code === '23505') {
      return res.status(409).json({ error: 'Товар уже в избранном' });
    }
    // 23503 foreign_key_violation по товару: такого товара нет
    if (err.code === '23503' && err.constraint === 'favorites_product_id_fkey') {
      return res.status(404).json({ error: 'Товар не найден' });
    }
    next(err);
  }
});

// DELETE /api/favorites/:id — убрать товар из избранного.
// Условие user_id = $1 прямо в SQL: чужую строку удалить нельзя, ответ тот же 404, что и «нет такой»
router.delete('/:id', idParam, async (req, res) => {
  const { rowCount } = await pool.query(
    'DELETE FROM favorites WHERE user_id = $1 AND product_id = $2',
    [req.user.id, req.params.id],
  );
  if (rowCount === 0) {
    return res.status(404).json({ error: 'Товара нет в избранном' });
  }
  res.status(204).end();
});

export default router;
