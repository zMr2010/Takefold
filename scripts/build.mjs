import { build } from 'esbuild'
import { readFile, mkdir, writeFile } from 'node:fs/promises'

const shared = { bundle: true, minify: true, write: false, target: 'es2022', legalComments: 'inline' }
const worker = await build({ ...shared, entryPoints: ['src/worker.ts'] })
const [mp3, srt] = await Promise.all([readFile('assets/demo.mp3'), readFile('assets/demo.srt', 'utf8')])
const app = await build({
  ...shared,
  entryPoints: ['src/main.tsx'],
  define: {
    'process.env.NODE_ENV': '"production"',
    WORKER_SOURCE: JSON.stringify(worker.outputFiles[0].text),
    DEMO_MP3: JSON.stringify(mp3.toString('base64')),
    DEMO_SRT: JSON.stringify(srt),
  },
})
const css = await readFile('src/studio.css', 'utf8')
const licenses = await Promise.all(
  ['react', 'react-dom', 'scheduler', 'lucide-react'].map(
    async (pkg) => pkg + '\n' + (await readFile('node_modules/' + pkg + '/LICENSE', 'utf8')),
  ),
)
licenses.unshift(await readFile('LICENSE', 'utf8'))
const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; worker-src blob:; connect-src 'none'; base-uri 'none'; form-action 'none'">
<title>Takefold · 一遍过</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%23c2f56b'/%3E%3Cpath d='M7 12v9m6-15v20m6-17v14m6-11v8' stroke='%23171918' stroke-width='3'/%3E%3C/svg%3E">
<style>${css}</style></head><body><div id="root"></div>
<script>${app.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')}</script>
<!-- ${licenses.join('\n\n').replaceAll('--', '- -')} -->
</body></html>`
if (process.argv.includes('--portable')) await writeFile('Takefold.html', html)
await mkdir('dist', { recursive: true })
await writeFile('dist/index.html', html)
console.log(`Takefold offline · dist/index.html · ${Math.ceil(Buffer.byteLength(html) / 1024)} KiB`)
