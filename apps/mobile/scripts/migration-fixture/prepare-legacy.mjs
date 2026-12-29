// Run only in the dedicated CI fixture checkout; never replace a real dist or touch signing keys.
import {mkdir, copyFile, stat, readFile, writeFile} from 'node:fs/promises';
import {resolve, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
if(process.env.GITHUB_ACTIONS!=='true'||process.env.CUTIT_SYNTHETIC_MIGRATION_FIXTURE!=='1')throw Error('Disposable CI fixture only');
const here=dirname(fileURLToPath(import.meta.url));
const dist=resolve(here,'../../../host-shell/dist');
const config=resolve(here,'../../../host-shell/capacitor.config.ts');
if(!(await stat(config)).isFile())throw Error('Wrong fixture checkout');
// mkdir without recursive or force fails if a real build is present; never delete it.
await mkdir(dist);
for(const name of ['index.html','seed.js','service-worker.js'])await copyFile(resolve(here,'legacy',name),resolve(dist,name));
// Build exact source fixture script without a fetch (the offline page has connect-src none).
const rich = JSON.parse(await readFile(resolve(here,'legacy','rich-source.json'),'utf8'));
await writeFile(resolve(dist,'rich-source.js'),'globalThis.__CUTIT_RICH_FIXTURE='+JSON.stringify(rich)+';\n');
console.log('Prepared synthetic offline Capacitor fixture assets');
