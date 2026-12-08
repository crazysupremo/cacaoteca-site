// Gera public/index.html (comprimido e difícil de ler) a partir de src/index.html.
// Edite sempre src/index.html e depois corra:  npm run build
import { readFile, writeFile } from 'node:fs/promises';
import { transform } from 'esbuild';

const src = await readFile(new URL('./src/index.html', import.meta.url), 'utf8');

// Divide o HTML em blocos <style>, <script> e o resto
const parts = src.split(/(<style>[\s\S]*?<\/style>|<script>[\s\S]*?<\/script>)/);
let out = '';
for (const part of parts) {
  if (part.startsWith('<style>')) {
    const css = part.slice(7, -8);
    const r = await transform(css, { loader: 'css', minify: true });
    out += '<style>' + r.code.trim() + '</style>';
  } else if (part.startsWith('<script>')) {
    const js = part.slice(8, -9);
    const r = await transform(js, { loader: 'js', minify: true, target: 'es2020', legalComments: 'none' });
    out += '<script>' + r.code.trim().replace(/<\/script/gi, '<\\/script') + '</script>';
  } else {
    out += part
      .replace(/<!--[\s\S]*?-->/g, '')   // tira comentários
      .replace(/>\s*\n\s*</g, '><')       // tira quebras de linha entre etiquetas
      .replace(/\n\s*/g, ' ');            // junta o resto numa linha
  }
}
await writeFile(new URL('./public/index.html', import.meta.url), out);
console.log(`public/index.html: ${(src.length / 1024).toFixed(0)} KB → ${(out.length / 1024).toFixed(0)} KB`);
