#!/usr/bin/env node
/**
 * S3 falso de la simulación: solo escucha en 127.0.0.1 y nunca habla con AWS.
 *
 * La página de simulación usa S3_ENDPOINT=http://127.0.0.1:<puerto> con
 * forcePathStyle (src/lib/s3.js), así que todo pedido llega aquí como
 * /<bucket>/<llave>. Cualquier objeto "existe": si la llave termina en
 * .webp/.jpg/.jpeg/.png es una imagen de 1×1 (alcanza para que
 * confirmProfilePicture acepte una foto de perfil), y si no, un PDF chico
 * (alcanza para que confirmProof acepte un comprobante al pagarle a un tutor).
 * Responde CORS para que el navegador pueda subir con la URL firmada.
 *
 *   node scripts/sim/s3-falso.mjs <puerto>   (lo arranca `sim start`)
 */

import http from 'node:http';

const port = Number(process.argv[2]);
if (!Number.isInteger(port) || port <= 0) {
  console.error('[s3-falso] uso: s3-falso.mjs <puerto>');
  process.exit(1);
}

const PDF = Buffer.from('%PDF-1.4\n% comprobante de simulación\n%%EOF\n');
// PNG de 1×1. El navegador la pinta aunque se sirva como webp o jpeg.
const IMAGE = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
const IMAGE_TYPES = { webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' };

function objectFor(url) {
  const ext = /\.([a-z0-9]+)(?:\?|$)/i.exec(url || '')?.[1]?.toLowerCase();
  const type = IMAGE_TYPES[ext];
  return type ? { body: IMAGE, type } : { body: PDF, type: 'application/pdf' };
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, HEAD, PUT, POST, DELETE',
  'access-control-allow-headers': '*',
  'access-control-expose-headers': 'etag',
};

const server = http.createServer((req, res) => {
  console.log(`[s3-falso] ${new Date().toISOString()} ${req.method} ${req.url}`);
  req.resume(); // descarta el cuerpo (subidas)
  req.on('end', () => {
    const common = { ...CORS, etag: '"sim"', 'x-amz-request-id': 'sim' };
    if (req.method === 'OPTIONS') {
      res.writeHead(204, common);
      res.end();
      return;
    }
    if (req.method === 'HEAD' || req.method === 'GET') {
      const { body, type } = objectFor(req.url);
      res.writeHead(200, {
        ...common,
        'content-type': type,
        'content-length': body.length,
        'last-modified': new Date().toUTCString(),
      });
      res.end(req.method === 'GET' ? body : undefined);
      return;
    }
    if (req.method === 'DELETE') {
      res.writeHead(204, common);
      res.end();
      return;
    }
    if (req.method === 'POST') {
      // DeleteObjects y similares: respuesta vacía válida.
      res.writeHead(200, { ...common, 'content-type': 'application/xml' });
      res.end('<?xml version="1.0" encoding="UTF-8"?><DeleteResult></DeleteResult>');
      return;
    }
    // PUT: subida o etiquetas (?tagging).
    res.writeHead(200, common);
    res.end();
  });
});

server.listen(port, '127.0.0.1', () => {
  console.log(`[s3-falso] escuchando en http://127.0.0.1:${port}`);
});
