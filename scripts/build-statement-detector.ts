import {createRequire} from 'node:module';
import {join,resolve} from 'node:path';

/** Reuse the pinned build dependency already owned by tsx; no runtime loader or new service. */
export async function buildStatementDetector(destination:string,source=process.cwd()){
 const repo=resolve(source),require=createRequire(join(repo,'package.json'));
 const {build}=createRequire(require.resolve('tsx/package.json'))('esbuild') as {build:(options:Record<string,unknown>)=>Promise<unknown>};
 for(const [entry,outfile] of [['statement-account-detection.ts',destination],['statement-processing.ts',join(resolve(destination,'..'),'statement-processing.cjs')],['near-ledger-refresh.ts',join(resolve(destination,'..'),'near-ledger-refresh.cjs')],['report-refresh-job.ts',join(resolve(destination,'..'),'report-refresh-job.cjs')],['bank-integrations.ts',join(resolve(destination,'..'),'bank-integrations.cjs')]])await build({entryPoints:[join(repo,'scripts',entry!)],outfile,tsconfig:join(repo,'tsconfig.json'),bundle:true,external:['playwright-core'],platform:'node',format:'cjs',target:'node24',logLevel:'silent'});
}
