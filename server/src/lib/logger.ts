import { pino, type Logger } from 'pino';

export function createLogger(level: string): Logger {
  return pino({
    level,
    // Defence in depth: never log credentials or financial free-text even if they end up in a log call.
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'res.headers["set-cookie"]',
        '*.password',
        '*.pdfPassword',
        '*.idToken',
        '*.apiKey',
      ],
      censor: '[redacted]',
    },
  });
}
