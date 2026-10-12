import {personalMailOrigins} from './privat-flow.mjs';
const action=document.querySelector('#allow'),state=document.querySelector('#state');
action.addEventListener('click',async()=>{
 action.disabled=true;
 try{const granted=await chrome.permissions.request({origins:personalMailOrigins});state.textContent=granted?'Доступ надано. Оновлення можна запустити в MoneyWave.':'Доступ не надано.';if(!granted)action.disabled=false;}
 catch{state.textContent='Не вдалося надати доступ.';action.disabled=false;}
});
