import { rateLimit } from 'express-rate-limit';

// Лимит на регистрацию: защита от массового создания аккаунтов.
// Лимит на вход (loginLimiter) лежит в routes/auth.js.
export const registerLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // окно 15 минут
  limit: 10,                // не больше 10 регистраций с одного IP
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Слишком много попыток. Попробуйте через 15 минут' },
  // автотесты регистрируют десятки пользователей — лимит им не нужен
  skip: () => process.env.NODE_ENV === 'test',
});
