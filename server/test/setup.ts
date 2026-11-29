import { randomUUID } from 'node:crypto';

import mongoose from 'mongoose';
import { afterAll, beforeAll } from 'vitest';

/**
 * Integration tests run against a real MongoDB (local container or CI service).
 * Each test file gets its own throwaway database, dropped afterwards.
 */
const baseUri = process.env.MONGODB_TEST_URI ?? 'mongodb://127.0.0.1:27017';
export const TEST_DB_URI = `${baseUri.replace(/\/$/, '')}/et_test_${randomUUID().slice(0, 8)}`;
process.env.MONGODB_URI = TEST_DB_URI;

beforeAll(async () => {
  await mongoose.connect(TEST_DB_URI, { serverSelectionTimeoutMS: 5_000 });
});

afterAll(async () => {
  if (mongoose.connection.readyState === mongoose.ConnectionStates.connected) {
    await mongoose.connection.dropDatabase();
  }
  await mongoose.disconnect();
});
