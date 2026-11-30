import { z } from 'zod';

// Строка с понятными сообщениями на русском вместо английских «Required»
const text = () =>
  z.string({ required_error: 'Обязательное поле', invalid_type_error: 'Должна быть строкой' });

// Схемы описывают, что сервер готов принять от клиента.
// Всё, чего в схеме нет (например, role), zod молча отбрасывает.

export const registerSchema = z.object({
  name: text().trim().min(2, 'Имя — минимум 2 символа').max(100, 'Имя — максимум 100 символов'),
  email: text().trim().toLowerCase().email('Некорректный e-mail').max(254),
  // bcrypt учитывает только первые 72 байта, а гигантский пароль замедляет сервер
  password: text().min(8, 'Пароль — минимум 8 символов').max(72, 'Пароль — максимум 72 символа'),
});

export const loginSchema = z.object({
  email: text().trim().toLowerCase().email('Некорректный e-mail').max(254),
  password: text().min(1, 'Введите пароль').max(72, 'Пароль — максимум 72 символа'),
});

// Пустые необязательные строки и null превращаем в undefined
const optionalText = (max) =>
  z.preprocess(
    (v) => (v === null || (typeof v === 'string' && v.trim() === '') ? undefined : v),
    text().trim().max(max, `Максимум ${max} символов`).optional(),
  );

// price в БД — INTEGER, поэтому только целые; z.coerce принимает и "3500" из формы
export const productSchema = z.object({
  name: text().trim().min(2, 'Название — минимум 2 символа').max(200, 'Название — максимум 200 символов'),
  category: optionalText(50),
  price: z.coerce
    .number({ invalid_type_error: 'Цена должна быть числом' })
    .int('Цена должна быть целым числом')
    .positive('Цена должна быть больше 0')
    .max(10_000_000, 'Цена слишком большая'),
  unit: optionalText(20),
  image: optionalText(500),
  // остаток на складе; необязателен (при создании по умолчанию 0)
  stock: z.preprocess(
    (v) => (v === '' || v === null ? undefined : v),
    z.coerce
      .number({ invalid_type_error: 'Остаток должен быть числом' })
      .int('Остаток должен быть целым числом')
      .min(0, 'Остаток не может быть отрицательным')
      .max(1_000_000, 'Слишком большой остаток')
      .optional(),
  ),
});

export const orderSchema = z.object({
  product_id: z.preprocess(
    (v) => (v === '' || v === null ? undefined : v),
    z.coerce.number().int().positive('Некорректный товар').optional(),
  ),
  name: text().trim().min(2, 'Имя — минимум 2 символа').max(100, 'Имя — максимум 100 символов'),
  email: text().trim().toLowerCase().email('Некорректный e-mail').max(254),
  phone: optionalText(30),
  quantity: z.coerce
    .number({ invalid_type_error: 'Объём должен быть числом' })
    .int('Объём должен быть целым числом')
    .min(10, 'Минимальный объём заказа — 10 кг')
    .max(1_000_000, 'Слишком большой объём'),
  date: z.preprocess(
    (v) => (v === '' || v === null ? undefined : v),
    text().regex(/^\d{4}-\d{2}-\d{2}$/, 'Дата в формате ГГГГ-ММ-ДД').optional(),
  ),
  comment: optionalText(1000),
});

export const orderStatusSchema = z.object({
  status: z.enum(['new', 'processing', 'done', 'cancelled'], {
    errorMap: () => ({ message: 'Статус: new, processing, done или cancelled' }),
  }),
});

// Заказ из корзины. Цен и суммы в схеме НЕТ: их считает сервер по базе, лишние поля отбрасываются
export const purchaseSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.number({ invalid_type_error: 'Некорректный товар' }).int().positive('Некорректный товар'),
        quantity: z
          .number({ invalid_type_error: 'Количество должно быть числом' })
          .int('Количество — целое число')
          .min(1, 'Количество — не меньше 1')
          .max(100, 'Не больше 100 штук одного товара'),
      }),
      { required_error: 'Корзина пуста', invalid_type_error: 'Корзина должна быть списком' },
    )
    .min(1, 'Корзина пуста')
    .max(50, 'Слишком много позиций'),
  address: text().trim().min(5, 'Укажите адрес доставки').max(200, 'Адрес — максимум 200 символов'),
});
