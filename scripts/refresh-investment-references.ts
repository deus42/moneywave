import {join} from 'node:path';
import {resolveMoneyWavePaths} from '../src/server/runtime/paths';
import {PublicInvestmentReferences} from './investment-references';
try{console.log(JSON.stringify(await new PublicInvestmentReferences(join(resolveMoneyWavePaths().dataRoot,'public-investment-references.json')).refresh()));}catch{console.error('INVESTMENT_REFERENCES_FAILED');process.exitCode=1;}
