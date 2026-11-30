// Проверяет req.body по схеме zod. При ошибке — 400 и список проблемных полей.
// При успехе в req.body остаются только очищенные данные (лишние поля отброшены).
export const validate = (schema) => (req, res, next) => {
  const result = schema.safeParse(req.body ?? {});
  if (!result.success) {
    return res.status(400).json({
      error: 'Ошибка валидации',
      details: result.error.issues.map((i) => ({
        field: i.path.join('.'),
        message: i.message,
      })),
    });
  }
  req.body = result.data;
  next();
};

// Для маршрутов с /:id: 'abc' и '-1' не должны доходить до базы
export function idParam(req, res, next) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Некорректный id' });
  }
  req.params.id = id;
  next();
}
