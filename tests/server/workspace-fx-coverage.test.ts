import {describe,expect,it} from 'vitest';
import {initialState,reportSchema,summary} from '@/server/workspace/model';

function fixture(fx:Array<number|null>) {
 return reportSchema.parse({version:1,coverage:{start:'2090-01-01',end:'2090-03-31',generatedAt:'2090-04-01'},ledgerDigest:'synthetic',sources:[],rows:[],plan:{},collections:[],
  months:fx.map((value,i)=>({month:`2090-0${i+1}`,income:50000,tax:1000,bank:20,grossSpending:0,netSpending:0,partial:false,fx:value}))});
}

describe('partial FX estimate coverage',()=>{
 it('retains prior estimates after an unknown month is appended, without modifying evidence',()=>{
  const report=fixture([1250,-250,null]),before=structuredClone(report),state=initialState(report);
  const all=summary(report,state,'all','2090-04-01');
  expect(all).toMatchObject({fx:1000,fxMissingMonths:['2090-03']});
  expect(all.income-all.net-all.tax-all.bank-all.fx!).toBe(all.remainder-1000);
  expect(report).toEqual(before);
  expect(summary(report,state,'2090-01','2090-04-01')).toMatchObject({fx:1250,fxMissingMonths:[]});
  expect(summary(report,state,'2090-03','2090-04-01')).toMatchObject({fx:null,fxMissingMonths:['2090-03']});
 });
 it('distinguishes an estimated zero from no estimates',()=>{
  const zero=fixture([0,null]),unknown=fixture([null,null]);
  expect(summary(zero,initialState(zero),'all','2090-04-01')).toMatchObject({fx:0,fxMissingMonths:['2090-02']});
  expect(summary(unknown,initialState(unknown),'all','2090-04-01')).toMatchObject({fx:null,fxMissingMonths:['2090-01','2090-02']});
 });
 it('retains signed totals with complete coverage',()=>{
  const report=fixture([100,-250,0]);
  expect(summary(report,initialState(report),'all','2090-04-01')).toMatchObject({fx:-150,fxMissingMonths:[]});
 });
});
