import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApp } from '../server.ts';

const app = createApp();

export default function handler(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url || '/', 'http://localhost');
  const route = url.searchParams.get('__attendance_route');
  url.searchParams.delete('__attendance_route');

  // Vercel can pass the rewrite destination as the request URL.
  if (url.pathname === '/api/handler' && route) {
    url.pathname = '/api/' + route;
  }
  req.url = url.pathname + url.search;
  app(req, res);
}
