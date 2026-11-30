-- 013_purchases.sql — оформление заказов (ЛР13). Скрипт можно запускать повторно: он ничего не сломает.
-- Таблицы названы purchases / purchase_items, потому что таблица orders у нас уже занята:
-- в ней лежат оптовые «заявки» с формы на сайте (ЛР3–ЛР7).
BEGIN;

-- остаток товара; CHECK — последняя линия защиты от «минус 3 банок мёда»
ALTER TABLE products ADD COLUMN IF NOT EXISTS stock integer NOT NULL DEFAULT 0;
ALTER TABLE products DROP CONSTRAINT IF EXISTS products_stock_check;
ALTER TABLE products ADD CONSTRAINT products_stock_check CHECK (stock >= 0);

CREATE TABLE IF NOT EXISTS purchases (
  id         serial PRIMARY KEY,
  buyer_id   integer NOT NULL REFERENCES users(id),
  status     text NOT NULL DEFAULT 'new'
             CHECK (status IN ('new', 'confirmed', 'shipped', 'cancelled')),
  total      integer NOT NULL CHECK (total > 0),
  address    text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- позиции заказа; price — цена НА МОМЕНТ заказа, а не ссылка на текущую цену товара
CREATE TABLE IF NOT EXISTS purchase_items (
  purchase_id integer NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  product_id  integer NOT NULL REFERENCES products(id),
  quantity    integer NOT NULL CHECK (quantity > 0),
  price       integer NOT NULL CHECK (price > 0),
  PRIMARY KEY (purchase_id, product_id)
);

CREATE INDEX IF NOT EXISTS purchases_buyer_id_idx ON purchases (buyer_id);
CREATE INDEX IF NOT EXISTS purchase_items_product_id_idx ON purchase_items (product_id);

COMMIT;
