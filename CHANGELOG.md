# Changelog

Формат — [Keep a Changelog](https://keepachangelog.com/ru/1.1.0/), версии — [SemVer](https://semver.org/lang/ru/).

## [1.0.0] — 2026-11-16

### Added
- Валидация входных данных на сервере (zod): регистрация, вход, товары, заявки; ответ `400` со списком `details`.
- Проверка параметра `/:id` (`idParam`): `abc`, `-1`, `0` → `400`.
- Лимит на регистрацию: 10 попыток / 15 мин с одного IP.
- Тесты валидации, заголовков безопасности, CORS и лимита размера тела.
- Каталог, заявки, JWT-авторизация, тесты, CI/CD (из ЛР6–ЛР10).

### Security
- helmet, CORS только для адресов из `CORS_ORIGIN`, лимит тела 10 КБ, лимит попыток входа, `trust proxy` для Render.

### Changed
- Валидация товаров и заявок вынесена из обработчиков в схемы zod; цена товара — целое число > 0.

## [1.1.0] — 2026-11-30

### Added
- Заказы из корзины: `POST /api/purchases` (транзакция, блокировка строк, 409 при нехватке), `GET /api/purchases/my`, `GET /api/purchases/incoming`, `POST /api/purchases/:id/cancel`.
- Остаток товара `stock`; миграция `db/013_purchases.sql`, скрипт `scripts/apply-sql.js`.
- Тесты заказов: откат, цена из базы, права, отмена, гонка.

### Changed
- `db:migrate` применяет и пронумерованные файлы `db/NNN_*.sql`.
- Товар, на который есть заказы, удалить нельзя (409).

## [1.2.0] — 2026-12-06

### Added
- Избранное: `GET /api/favorites`, `POST /api/favorites/:id`, `DELETE /api/favorites/:id` (только для вошедших, избранное всегда своё).
- Миграция `db/014_favorites.sql`: таблица `favorites` с `PRIMARY KEY (user_id, product_id)` и каскадным удалением.
- Тесты избранного (права, дубли и гонка, валидация, каскад); запросы избранного в Postman-коллекции.
- Шаблон описания PR (`.github/pull_request_template.md`).

### Changed
- `db/schema.sql` удаляет `favorites` первой (ссылается на `users` и `products`); `/api/about` возвращает версию `1.2`.

