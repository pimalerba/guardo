// Servidor estático local para testar o site/ (só módulos nativos do Node, sem dependências).
// Imita o GitHub Pages: pasta sem barra redireciona para a barra final, "/" serve index.html
// e caminho inexistente devolve 404.html com status 404.
//
// Uso: node scripts/servir-site.js [pasta=site] [porta=8080] [prefixo=]
// Exemplo (simular github.io/guardo/): node scripts/servir-site.js C:\tmp\guardo 8081 /guardo
const http = require('http');
const fs = require('fs');
const path = require('path');

const root = path.resolve(process.argv[2] || 'site');
const port = Number(process.argv[3] || 8080);
const prefix = (process.argv[4] || '').replace(/\/$/, '');

const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.xml': 'application/xml',
  '.txt': 'text/plain; charset=utf-8',
};

function notFound(res) {
  const page = path.join(root, '404.html');
  res.writeHead(404, { 'content-type': types['.html'] });
  res.end(fs.existsSync(page) ? fs.readFileSync(page) : 'Not found');
}

http
  .createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    if (prefix && url !== prefix && !url.startsWith(prefix + '/')) return notFound(res);
    const rel = prefix ? url.slice(prefix.length) || '/' : url;
    if (prefix && url === prefix) {
      res.writeHead(301, { location: prefix + '/' });
      return res.end();
    }
    let file = path.join(root, rel);
    if (!file.startsWith(root)) return notFound(res);
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) {
      if (!rel.endsWith('/')) {
        res.writeHead(301, { location: url + '/' });
        return res.end();
      }
      file = path.join(file, 'index.html');
    }
    if (!fs.existsSync(file)) return notFound(res);
    res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  })
  .listen(port, () => console.log(`Servindo ${root} em http://localhost:${port}${prefix}/`));
