const test=require('node:test'),assert=require('node:assert/strict');
const {period,buildCurve}=require('../lib/abc-core'),r=require('../lib/abc-reports'),efd=require('../lib/efd-sync');
test('older MAPAS needs only the named map column, regardless of vehicle/plate layout',()=>{
  assert.deepEqual(r.mapNumbersFromSheets([{rows:['A1:Roteirização','B3:Nº Mapa | C3:Motorista','B4:001235 | C4:Operador','B5:1236 | C5:Outro','B6:Total']}]),[1235,1236]);
  assert.throws(()=>r.mapNumbersFromSheets([{rows:['A1:Veículo','A2:1235']}]),/MAP_COLUMN_MISSING/);
});
test('observed headerless MAPAS validates map, plate and vehicle together',()=>{
  assert.deepEqual(r.mapNumbersFromSheets([{rows:['A1:523681 | B1:RJM5A12 | C1:291','A2:523682 | B2:LSC8380 | C2:223']}]),[523681,523682]);
  assert.throws(()=>r.mapNumbersFromSheets([{rows:['A1:523681 | B1:not a plate | C1:291']}]),/MAP_COLUMN_MISSING/);
});
test('anchored historical layout retains maps with incomplete vehicle metadata',()=>{
  const rows=Array.from({length:5},(_,i)=>'A'+(i+1)+':'+(523681+i)+' | B'+(i+1)+':RJM5A12 | C'+(i+1)+':291');
  assert.deepEqual(r.mapNumbersFromSheets([{rows:[...rows,'A6:523690','B7:Observação']}]),[523681,523682,523683,523684,523685,523690]);
  assert.throws(()=>r.mapNumbersFromSheets([{rows:[...rows,'A6:invalid | B6:RJM5A12']}]),/INVALID_MAP_COLUMN_A/);
});
test('November closes August–October and January crosses the year boundary',()=>{
  assert.deepEqual(period('2026-11'),{month:'2026-11',date_from:'2026-08-01',date_to:'2026-10-31'});
  assert.deepEqual(period('2027-01'),{month:'2027-01',date_from:'2026-10-01',date_to:'2026-12-31'});
  assert.equal(period('2028-03').date_to,'2028-02-29');assert.throws(()=>period('2026-13'));
});
test('sales aggregates repeated products; totals and grouping labels are not products',()=>{
  const rows=r.records('Relatório;\nProduto;Nome Produto;Total;Total\n001;Cerveja;99;1.234,50\n001;Cerveja;99;2,5\nTotal geral;;;1237\n');
  assert.deepEqual(r.salesRows(rows),[{sku_code:'1',name:'Cerveja',boxes:1237}]);
  assert.equal(r.number('12.50'),12.5);assert.equal(r.number('1.200,50'),1200.5);assert.throws(()=>r.number('12x'));
});
test('map bounds keep the exact opening file and reject a missing start boundary',()=>{
  const oldI=efd.inventory,oldM=efd.mapsRows;
  try{
    const files=['MAPAS 01.08.2026.xlsx','MAPAS 15.09.2026.xlsx','MAPAS 31.10.2026.xlsx'].map(name=>({name,relative_path:name,modified_at:'2026-11-01',size:1}));
    efd.inventory=()=>({files,errors:[]});efd.mapsRows=(_,f)=>({rows:[{map:f.name.includes('01.08')?'101':'999'}],excluded:[{map:f.name.includes('01.08')?'100':'1000'}]});
    const bounds=r.mapBounds('/maps',period('2026-11'));
    assert.deepEqual([bounds.map_from,bounds.map_to],['100','1000']);
    files.shift();assert.throws(()=>r.mapBounds('/maps',period('2026-11')),/ABC_BOUNDARY_DATE_MISSING/);
  }finally{efd.inventory=oldI;efd.mapsRows=oldM;}
});
test('map bounds use the next period first map as an exclusive end when the last day has no MAPAS file',()=>{
  const oldI=efd.inventory,oldM=efd.mapsRows;
  try{
    const files=['MAPAS 01.09.2026.xlsx','MAPAS 28.11.2026.xlsx','MAPAS 01.12.2026.xlsx'].map(name=>({name,relative_path:name,modified_at:'2026-12-01',size:1}));
    efd.inventory=()=>({files,errors:[]});
    efd.mapsRows=(_,f)=>{
      if(f.name.includes('01.09'))return{rows:[{map:'102'}],excluded:[{map:'100'}]};
      if(f.name.includes('28.11'))return{rows:[{map:'198'}],excluded:[{map:'200'}]};
      return{rows:[{map:'302'}],excluded:[{map:'300'}]};
    };
    const bounds=r.mapBounds('/maps',{...period('2026-12')});
    assert.equal(bounds.map_from,'100');
    assert.equal(bounds.map_to,'299');
    assert.equal(bounds.next_source_date,'2026-12-01');
    assert.equal(bounds.map_to_basis_file,'MAPAS 01.12.2026.xlsx');
  }finally{efd.inventory=oldI;efd.mapsRows=oldM;}
});
test('picking counts operating dates, ignores closed pallets and refuses wrong map ranges',()=>{
  const row=(date,map,closed,boxes)=>({date,map,closed,boxes,product:'1',raw_values:Array(21).fill('')});
  const parsed={rows:[row('2026-08-01','100',false,10),row('2026-08-02','101',true,20),row('2026-11-01','102',false,50)]};
  const job={...period('2026-11'),map_from:'100',map_to:'102'};
  assert.deepEqual(r.pickingRows(parsed,job),{rows:[{sku_code:'1',boxes:10,name:''}],dates:['2026-08-01','2026-08-02'],excluded_rows:1});
  assert.throws(()=>r.pickingRows(parsed,{...job,map_to:'101'}),/MAP_OUTSIDE_RANGE/);
});
test('curve uses commercial factors once, separates areas and excludes giro assets',()=>{
  const sales=[{sku_code:'1',boxes:100},{sku_code:'2',boxes:10},{sku_code:'838',boxes:5},{sku_code:'24090',boxes:10000},{sku_code:'999',boxes:1}];
  const catalog=['1','2','838','24090'].map(sku_code=>({sku_code,sku_name:sku_code,factor_hecto_commercial:2,boxes_per_pallet:10}));
  const c=buildCurve(sales,[{sku_code:'1',boxes:10}],catalog,[{sku_code:'2'}],2);
  const reg=c.items.find(x=>x.area==='Regulador');assert.equal(reg.volume_hl,200);assert.equal(reg.volume_pallets,10);assert.equal(reg.avg_caixas,50);
  assert.equal(c.items.length,4);assert.deepEqual(c.asset_codes,['24090']);assert.deepEqual(c.skipped_codes,['999']);assert.throws(()=>buildCurve(sales,[],catalog,[{sku_code:'2'}],2),/EMPTY_AREA/);
});
test('server and agent use the same calculation implementation',async()=>{
  const server=await import('../../supabase/functions/abc-agent-api/abc-core.mjs');assert.deepEqual(server.period('2026-11'),period('2026-11'));
  const fs=require('fs'),path=require('path'),a=fs.readFileSync(path.join(__dirname,'../lib/abc-core.js'),'utf8').replace("'use strict';",'').replace('module.exports={period,buildCurve,calculateArea,norm};','export {period,buildCurve,calculateArea,norm};');
  assert.equal(fs.readFileSync(path.join(__dirname,'../../supabase/functions/abc-agent-api/abc-core.mjs'),'utf8'),a);
});

test('map bounds scan both annual folders when the period crosses January',()=>{
  const fs=require('fs'),oldExists=fs.existsSync,oldI=efd.inventory,oldM=efd.mapsRows;
  try{
    const visited=[];
    fs.existsSync=p=>String(p).endsWith('2026')||String(p).endsWith('2027');
    efd.inventory=root=>{
      visited.push(root);
      const names=String(root).endsWith('2026')
        ? ['MAPAS 01.10.2026.xlsx','MAPAS 30.12.2026.xlsx']
        : ['MAPAS 02.01.2027.xlsx'];
      return{errors:[],files:names.map(name=>({name,relative_path:name,modified_at:'2027-01-02',size:1}))};
    };
    efd.mapsRows=(_,f)=>{
      if(f.name.includes('01.10'))return{rows:[{map:'101'}],excluded:[{map:'100'}]};
      if(f.name.includes('30.12'))return{rows:[{map:'199'}],excluded:[{map:'200'}]};
      return{rows:[{map:'300'}],excluded:[{map:'301'}]};
    };
    const bounds=r.mapBounds('C:\\maps\\2026',period('2027-01'));
    assert.equal(visited.length,2);
    assert.ok(visited.some(p=>String(p).endsWith('2026')));
    assert.ok(visited.some(p=>String(p).endsWith('2027')));
    assert.equal(bounds.map_from,'100');
    assert.equal(bounds.map_to,'299');
    assert.equal(bounds.next_source_date,'2027-01-02');
  }finally{fs.existsSync=oldExists;efd.inventory=oldI;efd.mapsRows=oldM;}
});
