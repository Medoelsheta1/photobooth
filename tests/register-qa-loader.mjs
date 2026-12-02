import { register } from 'node:module';
register(new URL('./firebase-test-loader.mjs', import.meta.url), import.meta.url);
