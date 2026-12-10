import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Refusal } from '@cedarloom/core';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ERRORS } from './api.ts';
import { absent, HTML } from './ui-files.ts';

// The page runs its own inline scripts in an opaque origin, without network, and only in a frame of this app.
const PAGE_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; sandbox allow-scripts";

/** The bytes of the dashboard page in the second-brain config folder `folder`, or why it cannot be read. */
const page = async (folder: string): Promise<Buffer | Refusal> => {
  const path = join(folder, 'dashboard.html');
  try {
    return await readFile(path);
  } catch (error) {
    if (!absent(error)) throw error;
    const code = String(error.code);
    return code === 'ENOENT' || code === 'ENOTDIR'
      ? { code: 'vault.missing', params: { path } }
      : { code: 'vault.unreadable', params: { path, error: code } };
  }
};

const refuse = (reply: FastifyReply, refusal: Refusal): FastifyReply =>
  reply.code(refusal.code === 'vault.missing' ? 404 : 500).send(refusal);

/** GET /api/vault tells whether the dashboard page can be read; GET /api/vault/dashboard serves it for the sandboxed frame. */
export const vaultRoutes = (app: FastifyInstance, folder: string): void => {
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const status = z.strictObject({}).meta({ id: 'VaultStatus' });
  routes.get('/api/vault', { schema: { response: { 200: status, ...ERRORS } } }, async (_req, reply) => {
    const bytes = await page(folder);
    return Buffer.isBuffer(bytes) ? {} : refuse(reply, bytes);
  });
  // A page, not an API answer: the OpenAPI document leaves it out. Its refusals too get the page's policy.
  routes.get('/api/vault/dashboard', { schema: { hide: true } }, async (_req, reply) => {
    reply.header('content-security-policy', PAGE_CSP);
    const bytes = await page(folder);
    return Buffer.isBuffer(bytes) ? reply.type(HTML).send(bytes) : refuse(reply, bytes);
  });
};
