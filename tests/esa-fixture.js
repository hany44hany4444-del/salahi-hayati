// Synthetic times only. Builds a date-specific response for the ESA contract.
const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'});
const cairoDay=(d=new Date())=>{const p=Object.fromEntries(fmt.formatToParts(d).map(x=>[x.type,x.value]));return `${p.year}-${p.month}-${p.day}`};
function esaFixture(url,t){
  const params=new URL(url,'http://test.invalid').searchParams;
  const day=params.get('day')||cairoDay();
  return {ok:true,json:async()=>({schema:1, city:'Cairo', timezone:'Africa/Cairo',month:params.get('month'),
    source:'https://www.esa.gov.eg/monthlymwaket.aspx',updatedAt:new Date(Date.now()).toISOString(),days:{[day]:Object.fromEntries(Object.entries(t).map(([k,v])=>[k.toLowerCase(),v]))}})};
}
module.exports={esaFixture,cairoDay};
