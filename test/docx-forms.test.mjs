// Checks the Word-export builder against the printed CE and WCF.
// Run: node test/docx-forms.test.mjs
import fs from "node:fs";
import vm from "node:vm";
import { execFileSync } from "node:child_process";

const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
const inline = html.split("<script>").pop().split("</script>")[0];
if (!inline.includes('const APP_VER="2026-12-07.1"')) throw new Error("APP_VER was not bumped to 2026-12-07.1");

// Parse only. This fails on a syntax error in the inline script.
new Function(inline);

function el(){
  return {
    style:{},
    classList:{add(){},remove(){},toggle(){},contains(){return false}},
    dataset:{},
    textContent:"",innerHTML:"",value:"",
    onclick:null,onchange:null,oninput:null,onkeydown:null,onpointerdown:null,
    addEventListener(){},removeEventListener(){},appendChild(){},remove(){},
    click(){},focus(){},blur(){},setAttribute(){},getAttribute(){return ""},
    querySelector(){return el()},querySelectorAll(){return []},
    setPointerCapture(){},getContext(){return {}}
  };
}
const sandbox={
  console,
  document:{
    querySelector(){return el()},
    querySelectorAll(){return []},
    createElement(){return el()},
    addEventListener(){},
    body:el()
  },
  localStorage:{pl_size:"1024",pl_stamp:"1"},
  crypto:globalThis.crypto,
  URL,Blob,TextEncoder,TextDecoder,Uint8Array,DataView,ArrayBuffer,atob,btoa,
  fetch:async()=>({ok:false,text:async()=>""}),
  navigator:{},
  location:{pathname:"/",href:"http://localhost/",replace(){}},
  alert(){},confirm(){return false},
  setTimeout,clearTimeout,
  Image:class{set src(_){}},
  Promise,Date,Math,JSON,Number,String,Array,Object,Set,Map,RegExp,Error,parseFloat,parseInt,isNaN
};
sandbox.window=sandbox;
sandbox.addEventListener=()=>{};
sandbox.window.supabase={createClient(){return{auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange(){},signInWithPassword:async()=>({}),signOut:async()=>({}),updateUser:async()=>({})},from(){return this},select(){return this},storage:{from(){return{}}}}}};
// `rates` is a top-level let, so the test copy uses var and the builder sees this array.
const src=inline.replace(
  'let view="home",proj=null,items=[],filter="all",viewing=null,rates=[],focusProject=null;',
  'var view="home",proj=null,items=[],filter="all",viewing=null,rates=[],focusProject=null;'
);
vm.runInNewContext(src,sandbox,{filename:"index.html"});
await new Promise(r=>setTimeout(r,20));

sandbox.rates.push(
  {work_type:"Electrical",adj_pct:10,effective_from:"2020-01-01"},
  {work_type:"Building",adj_pct:5,effective_from:"2020-01-01"}
);

const assert=(cond,msg)=>{if(!cond)throw new Error(msg)};
const texts=xml=>[...xml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map(m=>m[1]
  .replaceAll("&amp;","&").replaceAll("&lt;","<").replaceAll("&gt;",">"));
const has=(xml,s)=>texts(xml).includes(s);
const before=(xml,a,b)=>{
  const t=texts(xml),ia=t.indexOf(a),ib=t.indexOf(b);
  assert(ia>=0,`missing ${a}`);
  assert(ib>=0,`missing ${b}`);
  assert(ia<ib,`${a} should come before ${b}`);
};

const elec={sor:"E-12",desc:"Install cable",type:"Electrical",qty:3,uom:"m",price:12.5,remarks:"night"};
const bare={sor:"X-1",desc:"Bakau pile",type:"",qty:2,uom:"no",price:8,remarks:""};
const ce={
  on:true,ref:"OR-14",po:"PO-HIDDEN-99",req:"Mr Tan & Co",job:"Replace pump <sump>",
  qdate:"2026-12-01",date:"2026-06-15",remarks:"not printed on the CE",
  phone:"6123 4567",signName:"Alex Tan",signPos:"Supervisor",signDate:"2026-12-02",
  sign2Name:"",sign2Pos:"Should Not Print",sign2Date:"2026-01-01",
  lines:[elec,bare]
};
const wcf={
  on:true,ref:"CB-14",po:"JTC-PO-5566",req:"Mr Tan",job:"Replace pump",
  date:"2026-11-20",loc:"Blk 12 pump room",remarks:"Access via side gate",
  phone:"6987 6543",lines:[{sor:"B-3",desc:"Repair door",type:"Building",qty:1,uom:"lot",price:100,remarks:"paint"}]
};

// Calculations stay qty x plain rate, then adjustment only on the total.
const c1=sandbox.wcfCalc(elec,"2026-06-15");
assert(c1.amt===37.5,"amount is qty x plain unit price");
assert(c1.pct===10,"adjustment comes from the rate table");
assert(c1.missing===false,"known work type has a rate");
assert(Math.abs(c1.tot-41.25)<1e-9,"total is amount x (1 + adj/100)");
const c2=sandbox.wcfCalc(bare,"2026-06-15");
assert(c2.missing===true&&c2.amt===16,"a missing rate still keeps qty x price");
assert(c2.pct==null,"missing rate has no percent");

const both=sandbox.docxSection({ce,wcf,name:"Pump job"},"ce")+sandbox.docxSection({ce,wcf,name:"Pump job"},"wcf");
const ceXml=sandbox.docxSection({ce,wcf,name:"Pump job"},"ce");
const wcfXml=sandbox.docxSection({ce,wcf,name:"Pump job"},"wcf");

assert(!has(ceXml,"Quotation")&&!ceXml.includes("Quotation"),"CE has no Quotation title");
assert(!has(ceXml,"Work Completion Form"),"CE has no WCF title");
assert(!ceXml.includes("PO-HIDDEN-99")&&!has(ceXml,"JTC PO Number: PO-HIDDEN-99"),"CE does not print a PO number");
assert(!has(ceXml,"CBRE Ref. No.: OR-14"),"CE uses Our ref, not the WCF label");
assert(has(ceXml,"Our Ref: OR-14"),"CE prints Our ref");
assert(has(ceXml,"Date: 01-Dec-26"),"CE date is the quote date");
assert(!has(ceXml,"Date: 15-Jun-26")&&!texts(ceXml).some(t=>t.includes("15-Jun-26")),"rate date is not the printed date");
assert(has(ceXml,"Attention: Mr Tan & Co"),"CE attention label, with the name escaped and decoded");
assert(has(ceXml,"RE: Replace pump <sump>"),"CE subject label");
for(const h of ["S/N","Ref No.","(SOR/Star Rate)","Description","Quantity","UOM","Unit Price","($) (B)","Amount ($)","(C) = (A) x (B)","Type of","Service","Adjustment","(%)","Total Amount ($)","(C) x (D)","Remarks"])assert(has(ceXml,h),"CE column "+h);
assert(has(ceXml,"$ 12.50")&&has(ceXml,"$ 37.50")&&has(ceXml,"$ 41.25"),"CE unit price is the plain rate; amount and total follow it");
assert(!texts(ceXml).includes("$ 13.75"),"CE does not show an adjusted unit price");
assert(has(ceXml,"$ 8.00")&&has(ceXml,"$ 16.00"),"second line uses the plain rate too");
assert(texts(ceXml).includes("–"),"a missing adjustment is a dash");
assert(has(ceXml,"Total Amount (Before GST)")&&has(ceXml,"$ 57.25"),"CE grand total is the sum of line totals");
assert(has(ceXml,"If the amount is agreeable to you, kindly issue a Purchase Order for us to proceed with the services. Thank you."),"PO request text");
assert(has(ceXml,"Note:"),"GST note heading");
assert(has(ceXml,"The above quote is subject to the prevailing Goods and Services Tax (GST) in Singapore."),"GST sentence");
assert(has(ceXml,"Payment term is 30 days from the date of invoice."),"payment term");
assert(has(ceXml,"Please contact the undersigned if you have any queries at 6123 4567."),"CE phone line");
assert(has(ceXml,"Yours faithfully,"),"closing");
before(ceXml,"Please contact the undersigned if you have any queries at 6123 4567.","Yours faithfully,");
assert(has(ceXml,"Name: Alex Tan")&&has(ceXml,"Position: Supervisor")&&has(ceXml,"Date: 02-Dec-26"),"first signature");
assert(!ceXml.includes("Should Not Print")&&!ceXml.includes("Jamie"),"second signature stays hidden until a name is saved");
assert(!has(ceXml,"not printed on the CE"),"CE remarks box is not part of the printout");
assert(has(ceXml,"night"),"line remarks are printed");
assert(ceXml.includes('w:jc w:val="right"'),"CE money columns are right aligned");

const ce2={...ce,sign2Name:"Jamie Lee",sign2Pos:"Manager",sign2Date:"2026-12-03",phone:""};
const ce2Xml=sandbox.docxSection({ce:ce2},"ce");
assert(!texts(ce2Xml).some(t=>t.startsWith("Please contact")),"no phone line when the number is blank");
assert(has(ce2Xml,"Name: Jamie Lee")&&has(ce2Xml,"Position: Manager")&&has(ce2Xml,"Date: 03-Dec-26"),"second signature when sign2Name is set");
before(ce2Xml,"Name: Alex Tan","Name: Jamie Lee");
assert((ce2Xml.match(/<w:gridCol w:w="4769"\/>/g)||[]).length===2,"the two signatures sit side by side");

assert(has(wcfXml,"Work Completion Form"),"WCF title");
assert(has(wcfXml,"CBRE Ref. No.: CB-14"),"WCF ref label");
assert(has(wcfXml,"Requested By: Mr Tan"),"WCF requested-by label");
assert(has(wcfXml,"JTC PO Number: JTC-PO-5566"),"WCF still prints the PO number");
assert(has(wcfXml,"Service Date: 20-Nov-26"),"WCF service date");
assert(has(wcfXml,"Description: Replace pump"),"WCF description");
assert(has(wcfXml,"Location: Blk 12 pump room"),"WCF location");
assert(has(wcfXml,"Adj. (%)")&&!has(wcfXml,"Adjustment (%)"),"WCF column headings stay as they were");
assert(has(wcfXml,"100.00")&&has(wcfXml,"105.00")&&!has(wcfXml,"$ 100.00"),"WCF line amounts keep the old formatting");
assert(has(wcfXml,"$ 105.00"),"WCF grand total");
assert(has(wcfXml,"This is to confirm the above works have been carried out satisfactorily in accordance with the contract specifications."),"WCF confirmation");
assert(has(wcfXml,"Please contact the undersigned if you have any queries at 6987 6543."),"WCF phone line");
before(wcfXml,"This is to confirm the above works have been carried out satisfactorily in accordance with the contract specifications.","Please contact the undersigned if you have any queries at 6987 6543.");
before(wcfXml,"Please contact the undersigned if you have any queries at 6987 6543.","Completed by:");
assert(has(wcfXml,"Completed by:")&&has(wcfXml,"Verified by:"),"WCF sign-off headings");
assert(texts(wcfXml).filter(t=>t==="Name / Position: ______________________").length===2,"each WCF sign-off has Name / Position");
assert(has(wcfXml,"Certified Job Completed & Costing correct by:"),"certified heading");
assert(has(wcfXml,"Name / Signature (JTC Officer): ______________________   Date: ______________"),"JTC officer line");
assert(has(wcfXml,"Remarks: Access via side gate"),"WCF remarks");
assert(wcfXml.includes("w:pBdr"),"signature line is drawn");

const wcfNoPhone={...wcf,phone:""};
const wcfQuiet=sandbox.docxSection({wcf:wcfNoPhone},"wcf");
assert(!texts(wcfQuiet).some(t=>t.startsWith("Please contact")),"WCF phone line is omitted when blank");

assert(sandbox.docxSection({wcf},"ce")==="","no CE section when the project has no CE");
assert(sandbox.docxSection({ce:{...ce,on:false},wcf},"ce")==="","a switched-off CE is left out");
assert(sandbox.docxSection({ce},"wcf")==="","no WCF section when the project has no WCF");
assert(sandbox.docxSection({ce:{on:false}},"ce")===""&&sandbox.docxSection({wcf:{on:false}},"wcf")==="","both off means neither form");

before(both,"Our Ref: OR-14","Work Completion Form");
before(both,"Yours faithfully,","Work Completion Form");
assert(!both.includes("Quotation"),"combined document has no Quotation title");

// Full file: CE only is the CE plus the photo report, same as print.
const photoItem={name:"Lobby glass",notes:"Seepage",before:[],after:[],extra:[]};
const ceOnly=await sandbox.buildDocx({name:"CE only job",ce,wcf:null},[photoItem]);
const ceDoc=Buffer.from(await ceOnly.arrayBuffer()).toString("utf8");
assert(ceDoc.includes("Our Ref: OR-14")&&!ceDoc.includes("Work Completion Form"),"CE-only file has the CE and not a WCF");
assert(ceDoc.includes("CE only job")&&ceDoc.includes("Before / After photo report"),"photo report still follows, as in print");
const ceBr=ceDoc.indexOf('w:type="page"'),ceName=ceDoc.indexOf("CE only job");
assert(ceBr>0&&ceBr<ceName,"photo report starts on a new page");

const wcfOnly=await sandbox.buildDocx({name:"WCF only job",wcf},[]);
const wcfDoc=Buffer.from(await wcfOnly.arrayBuffer()).toString("utf8");
assert(wcfDoc.includes("Work Completion Form")&&!wcfDoc.includes("Our Ref:"),"WCF-only file has no CE");
assert(!wcfDoc.includes("Yours faithfully"),"WCF-only file has no CE closing");

const neither=await sandbox.buildDocx({name:"Photos only"},[]);
const neitherDoc=Buffer.from(await neither.arrayBuffer()).toString("utf8");
assert(!neitherDoc.includes('w:type="page"')&&neitherDoc.includes("Photos only"),"no form means no leading page break");

const samplePr={
  name:"Blk 12 sump pump",
  ce:{...ce2,phone:"6123 4567",job:"Replace sump pump and valve"},
  wcf
};
const sample=await sandbox.buildDocx(samplePr,[photoItem]);
const sampleBuf=Buffer.from(await sample.arrayBuffer());
const samplePath=process.env.SAMPLE_DOCX||"/tmp/snaplog-ce-sample.docx";
fs.writeFileSync(samplePath,sampleBuf);
// The store-only zip should open, and document.xml should be well formed.
const xml=execFileSync("unzip",["-p",samplePath,"word/document.xml"],{encoding:"utf8"});
execFileSync("python3",["-c","import sys,xml.etree.ElementTree as ET; ET.fromstring(sys.stdin.read())"],{input:xml});
assert(xml.includes("Our Ref: OR-14")&&xml.indexOf("Our Ref: OR-14")<xml.indexOf("Work Completion Form"),"sample file leads with the CE");
const breaks=[...xml.matchAll(/w:type="page"/g)].map(m=>m.index);
assert(breaks.length===2,"CE and WCF are each followed by a page break");
assert(xml.indexOf("Yours faithfully")<breaks[0]&&breaks[0]<xml.indexOf("Work Completion Form")&&xml.indexOf("Work Completion Form")<breaks[1],"WCF starts on the page after the CE");
assert(xml.includes("Name: Jamie Lee")&&xml.includes("Please contact the undersigned if you have any queries at 6987 6543."),"sample has both signatures and the WCF phone line");

console.log("docx form tests passed");
console.log("sample:",samplePath);
