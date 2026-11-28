// Feriados calculados a partir das leis federais e validação de URN LEX.
// A lista é auxiliar: feriados estaduais, municipais e suspensões dos tribunais
// são cadastrados pelo escritório (dias_sem_expediente) e tudo exige conferência humana.

export interface Feriado { data:string; nome:string; fundamento:string; confirmar:boolean }

// URN LEX do LexML, ex.: urn:lex:br:federal:lei:2015-03-16;13105 ou urn:lex:br;parana:estadual:lei:...
export function urnLexValida(urn:string){return /^urn:lex:br[;:][a-z0-9:;.\-]{5,240}$/i.test(urn);}
export function linkLexml(urn:string){return `https://www.lexml.gov.br/urn/${urn}`;}

// Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher), em UTC.
export function pascoa(ano:number){
 const a=ano%19,b=Math.floor(ano/100),c=ano%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3);
 const h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451);
 const mes=Math.floor((h+l-7*m+114)/31),dia=((h+l-7*m+114)%31)+1;
 return new Date(Date.UTC(ano,mes-1,dia));
}
const ymd=(d:Date)=>d.toISOString().slice(0,10);
const mais=(d:Date,dias:number)=>new Date(d.valueOf()+dias*86400000);

const LEI_662='Lei 662/1949, art. 1º (redação da Lei 10.607/2002)';
export function feriadosDoAno(ano:number,justicaFederal=false):Feriado[]{
 const lista:Feriado[]=[];
 const add=(data:string,nome:string,fundamento:string,confirmar=false)=>lista.push({data,nome,fundamento,confirmar});
 const fixo=(md:string,nome:string,fundamento:string)=>add(`${ano}-${md}`,nome,fundamento);
 fixo('01-01','Confraternização Universal',LEI_662);
 fixo('04-21','Tiradentes',LEI_662);
 fixo('05-01','Dia do Trabalho',LEI_662);
 fixo('09-07','Independência do Brasil',LEI_662);
 fixo('10-12','Nossa Senhora Aparecida','Lei 6.802/1980');
 fixo('11-02','Finados',LEI_662);
 fixo('11-15','Proclamação da República',LEI_662);
 if(ano>=2024)fixo('11-20','Dia Nacional de Zumbi e da Consciência Negra','Lei 14.759/2023');
 fixo('12-25','Natal',LEI_662);
 const p=pascoa(ano);
 // Feriado religioso declarado em lei municipal: comum, mas não é feriado federal.
 add(ymd(mais(p,-2)),'Sexta-feira da Paixão','Lei 9.093/1995, art. 2º (depende de lei municipal)',true);
 if(justicaFederal){
  const jf='Lei 5.010/1966, art. 62';
  for(let d=1;d<=6;d++)add(`${ano}-01-0${d}`,'Recesso da Justiça Federal',`${jf}, I`);
  add(ymd(mais(p,-48)),'Segunda-feira de Carnaval',`${jf}, III`);
  add(ymd(mais(p,-47)),'Terça-feira de Carnaval',`${jf}, III`);
  for(let d=-4;d<=0;d++)add(ymd(mais(p,d)),'Semana Santa',`${jf}, II`);
  add(`${ano}-08-11`,'Dia do Advogado / fundação dos cursos jurídicos',`${jf}, IV`);
  add(`${ano}-11-01`,'Dia de Todos os Santos',`${jf}, IV`);
  add(`${ano}-11-02`,'Finados',`${jf}, IV`);
  add(`${ano}-12-08`,'Dia da Justiça',`${jf}, IV`);
  for(let d=20;d<=31;d++)add(`${ano}-12-${d}`,'Recesso da Justiça Federal',`${jf}, I`);
 }
 // Uma linha por data: a primeira ocorrência (lei nacional) prevalece; a Justiça Federal tira a dúvida da Sexta-feira da Paixão.
 const porData=new Map<string,Feriado>();
 for(const f of lista){const atual=porData.get(f.data);if(!atual)porData.set(f.data,f);else if(atual.confirmar&&!f.confirmar)porData.set(f.data,{...atual,fundamento:`${atual.fundamento}; ${f.fundamento}`,confirmar:false});}
 return [...porData.values()].sort((a,b)=>a.data.localeCompare(b.data));
}
