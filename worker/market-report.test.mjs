import assert from 'node:assert/strict';
import test from 'node:test';
import {marketReportDate,marketReportMessages,marketReportRows} from './market-report.js';

test('market summaries use Bangkok dates, deduct fulfilled amounts, and keep delivery days separate',()=>{
 const time=new Date('2026-12-31T17:30:00Z');
 assert.equal(marketReportDate(0,time),'2027-01-01');
 assert.equal(marketReportDate(1,time),'2027-01-02');
 const first='2027-01-01',second='2027-01-02';
 const order=(deliveryDate,qty,shipped,extra={})=>({
  id:deliveryDate,branch:'B01',status:'pending',deliveryDate,items:[{id:'RICE',qty,shipped}],...extra,
 });
 const state={
  products:[{id:'RICE',name:'ข้าวสาร',unit:'ถุง',category:'วัตถุดิบ',department:'ครัวกลาง',ingredientSource:'market'}],
  orders:[order(first,6,2),order(first,1,0,{status:'canceled'}),order(first,9,0,{closedShort:true}),order(second,2,0)],
 };
 assert.equal(marketReportRows(state,{date:first})[0].remaining,4);
 const [today,tomorrow]=marketReportMessages(state,[first,second],'https://test.local');
 assert.match(today.text,/ข้าวสาร — 4 ถุง/);
 assert.match(tomorrow.text,/ข้าวสาร — 2 ถุง/);
 assert.doesNotMatch(today.text,/ข้าวสาร — 2 ถุง/);
});

test('LINE lists products without department labels and combines matching units across departments',()=>{
 const date='2026-12-02';
 const state={
  products:[],
  orders:[{
   id:'A',branch:'B01',status:'pending',deliveryDate:date,items:[
    {id:'RICE',productName:'ข้าวสาร',productUnit:'ถุง',productCategory:'วัตถุดิบ',department:'ครัวกลาง',ingredientSource:'market',qty:2},
    {id:'RICE',productName:'ข้าวสาร',productUnit:'ถุง',productCategory:'วัตถุดิบ',department:'ห้องอาหาร',ingredientSource:'market',qty:3},
    {id:'RICE',productName:'ข้าวสาร',productUnit:'กิโลกรัม',productCategory:'วัตถุดิบ',department:'ครัวกลาง',ingredientSource:'market',qty:1},
   ],
  }],
 };
 const [{text}]=marketReportMessages(state,[date],'https://test.local');
 assert.match(text,/2 รายการ/);
 assert.match(text,/ข้าวสาร — 5 ถุง/);
 assert.match(text,/ข้าวสาร — 1 กิโลกรัม/);
 assert.doesNotMatch(text,/ครัวกลาง|ห้องอาหาร/);
});
