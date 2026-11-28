import {runInNewContext} from 'node:vm';
import {readFileSync} from 'node:fs';

/** src/web/format.js as plain script declarations, for tests that run frontend modules with runInNewContext. */
export const formatScript=readFileSync('src/web/format.js','utf8').replace(/^export /gmu,'');

/** Chosen one-line helpers from src/web/format.js, in the order given (a helper a module imports instead of declaring). */
export function formatDeclarations(...names:string[]):string{
 const lines=formatScript.split('\n');
 return names.map(name=>{const line=lines.find(l=>l.startsWith(`const ${name}=`));if(!line)throw Error(`FORMAT_HELPER_MISSING:${name}`);return line;}).join('\n');
}

/** A frontend module as one script: shared format helpers first, its imports dropped and `export` keywords removed. */
export function webScript(file:string):string{
 return formatScript+'\n'+readFileSync(`src/web/${file}`,'utf8').replace(/^import .*;$/gmu,'').replace(/^export /gmu,'');
}

/** Named exports of a frontend ES module (webScript), evaluated in a fresh context that supplies its browser globals. */
export function webExports<T>(file:string,names:string[],context:Record<string,unknown>={}):T{
 return runInNewContext(webScript(file)+`\n({${names.join(',')}})`,context) as T;
}
