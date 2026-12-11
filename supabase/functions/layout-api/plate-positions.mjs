export function platePositions(plan,area='picking'){
 if(!['picking','flow'].includes(area))throw new Error('Área de impressão inválida.');
 const positions=[];
 // Caixaria and frontal PF1/PF2 do not use signs. Flow Rack prints separately.
 for(const street of area==='picking'?(plan.main||[]):[]){
  (street.slots||[]).forEach((slot,index)=>{if(slot?.sku_code)positions.push({street:street.id,position:slot.position||index+1,code:String(slot.sku_code)});});
 }
 // Same two-column arrangement used by the Layout's Flow Rack.
 if(area==='flow'){
  const columns=Math.max(1,Number(plan.flow?.columns)||2);
  const rows=Math.max(1,Number(plan.flow?.rows)||Math.ceil((Number(plan.flow?.sku_capacity)||20)/columns));
  for(let column=0;column<columns;column++)for(let row=0;row<rows;row++){
   const item=plan.flow?.items?.[row*columns+column];
   if(item?.sku_code)positions.push({street:'FR'+(column+1),position:row+1,code:String(item.sku_code)});
  }
 }
 return positions;
}
