import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const lock=JSON.parse(readFileSync(resolve(root,'shared-skills.json'),'utf8'));
const args=process.argv.slice(2);
if(args.length<1 || args.length>2 || (args[1] && args[1]!=='--apply')) throw Error('Usage: node scripts/sync-shared-skills.mjs /path/to/ark-vet [--apply]');
const upstream=resolve(args[0]);
const apply=args[1]==='--apply';
let different=0;
for(const entry of lock.skills){
 const raw=execFileSync('git',['-C',upstream,'show',lock.revision+':plugins/ark-vet/skills/'+entry.name+'/SKILL.md'],{encoding:'utf8'});
 const overlay=entry.overlay?readFileSync(resolve(root,entry.overlay),'utf8'):'';
 const expected=raw.trimEnd()+'\n'+(overlay?'\n'+overlay.trim()+'\n':'');
 const target=resolve(root,lock.target,entry.name,'SKILL.md');
 if(!existsSync(target)) throw Error('Missing target: '+target);
 if(readFileSync(target,'utf8')!==expected){different++; console.log('DIFF '+entry.name); if(apply)writeFileSync(target,expected);}
 else console.log('OK '+entry.name);
}
if(different&&!apply)process.exitCode=1;
