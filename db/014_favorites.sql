-- 014_favorites.sql — избранные товары (ЛР14). Скрипт можно запускать повторно: он ничего не сломает.
-- Миграция только ДОБАВЛЯЕТ таблицу: старый код её не замечает, поэтому откат кода безопасен.
BEGIN;

CREATE TABLE IF NOT EXISTS favorites (
  -- удалили пользователя или товар — его строки в избранном исчезают сами (ON DELETE CASCADE)
  user_id    integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id integer NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- один и тот же товар нельзя добавить дважды, даже если два запроса придут одновременно
  PRIMARY KEY (user_id, product_id)
);

-- «у какого товара сколько в избранном» и быстрое удаление строк при удалении товара
CREATE INDEX IF NOT EXISTS favorites_product_id_idx ON favorites (product_id);

COMMIT;
