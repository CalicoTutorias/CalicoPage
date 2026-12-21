#!/usr/bin/env node
/**
 * S3 falso de la simulación: solo escucha en 127.0.0.1 y nunca habla con AWS.
 *
 * La página de simulación usa S3_ENDPOINT=http://127.0.0.1:<puerto> con
 * forcePathStyle (src/lib/s3.js), así que todo pedido llega aquí como
 * /<bucket>/<llave>. Cualquier objeto "existe" y es un PDF chico: alcanza
 * para que confirmProof acepte un comprobante al pagarle a un tutor.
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

const server = http.createServer((req, res) => {
  console.log(`[s3-falso] ${new Date().toISOString()} ${req.method} ${req.url}`);
  req.resume(); // descarta el cuerpo (subidas)
  req.on('end', () => {
    const common = { etag: '"sim"', 'x-amz-request-id': 'sim' };
    if (req.method === 'HEAD' || req.method === 'GET') {
      res.writeHead(200, {
        ...common,
        'content-type': 'application/pdf',
        'content-length': PDF.length,
        'last-modified': new Date().toUTCString(),
      });
      res.end(req.method === 'GET' ? PDF : undefined);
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
