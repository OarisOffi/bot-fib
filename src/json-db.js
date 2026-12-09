const fs = require('node:fs/promises');
const path = require('node:path');

const tables = ['setting','dispatchNotice','dispatchAttendance','recruitmentTicket','application','agent','promotion','discipline','caseFile','operation','interventionReport','serviceShift','warrant','auditLog','interactionDraft'];
const modelKeys = {
  setting:'key', dispatchNotice:'day', recruitmentTicket:'id', application:'id', agent:'badge',
  dispatchAttendance:'id', promotion:'id', discipline:'id', caseFile:'id', operation:'id',
  interventionReport:'id', serviceShift:'id', warrant:'id', auditLog:'id', interactionDraft:'id'
};
const uniqueKeys = {dispatchNotice:[['day']],dispatchAttendance:[['day','userId']],recruitmentTicket:[['channelId']],application:[['ticketId']],agent:[['badge'],['userId']]};
const now = () => new Date().toISOString();
const initial = () => Object.fromEntries(tables.map(t=>[t,[]]));
const clone = x => x == null ? x : JSON.parse(JSON.stringify(x),(key,value)=>key.endsWith('At')&&typeof value==='string'&&!Number.isNaN(Date.parse(value))?new Date(value):value);

class JsonDatabase {
  constructor(file = process.env.DB_PATH || './data/fib.json') {
    this.file=path.resolve(file); this.data=initial(); this.queue=Promise.resolve(); this.ready=this.load();
    for(const table of tables)this[table]=this.model(table);
  }
  async load(){
    await fs.mkdir(path.dirname(this.file),{recursive:true});
    try{const parsed=JSON.parse(await fs.readFile(this.file,'utf8'));for(const t of tables)if(Array.isArray(parsed[t]))this.data[t]=parsed[t];}
    catch(e){if(e.code!=='ENOENT')throw new Error(`Base JSON illisible (${this.file}) : ${e.message}`);await this.persist();}
  }
  async persist(){
    const temp=`${this.file}.${process.pid}.tmp`;
    await fs.writeFile(temp,JSON.stringify(this.data,null,2),'utf8');
    await fs.rename(temp,this.file);
  }
  write(fn){const task=this.queue.then(async()=>{await this.ready;const result=await fn();await this.persist();return clone(result);});this.queue=task.catch(()=>{});return task;}
  async read(fn){await this.ready;await this.queue;return clone(fn());}
  matches(row,where={}){
    if(!where)return true;
    for(const [key,value] of Object.entries(where)){
      if(value===undefined)continue;
      if(key==='AND'){if(!(Array.isArray(value)?value:[value]).every(w=>this.matches(row,w)))return false;continue;}
      if(key==='OR'){if(!(Array.isArray(value)?value:[value]).some(w=>this.matches(row,w)))return false;continue;}
      if(key==='NOT'){if(this.matches(row,value))return false;continue;}
      if(key==='day_userId'){if(row.day!==value.day||row.userId!==value.userId)return false;continue;}
      const actual=row[key];
      if(value&&typeof value==='object'&&!Array.isArray(value)&&!(value instanceof Date)){
        for(const [op,expected] of Object.entries(value)){
          const a=actual instanceof Date?actual.getTime():new Date(actual).getTime();const b=expected instanceof Date?expected.getTime():new Date(expected).getTime();
          if(op==='gte'&&!(a>=b)||op==='gt'&&!(a>b)||op==='lte'&&!(a<=b)||op==='lt'&&!(a<b)||op==='equals'&&actual!==expected||op==='not'&&actual===expected)return false;
          if(op==='in'&&!expected.includes(actual)||op==='notIn'&&expected.includes(actual))return false;
        }
      }else if(actual!==value)return false;
    }
    return true;
  }
  model(table){
    const rows=()=>this.data[table];
    const unique=(data,exclude)=>{for(const keyset of uniqueKeys[table]||[])if(data[keyset[0]]!=null&&rows().some(r=>r!==exclude&&keyset.every(k=>r[k]===data[k])))throw Object.assign(new Error(`Unique constraint violation: ${table}.${keyset.join('_')}`),{code:'P2002'});};
    return {
      findUnique:({where})=>this.read(()=>rows().find(r=>this.matches(r,where))||null),
      findFirst:({where={},orderBy,take}={})=>this.read(()=>{let a=rows().filter(r=>this.matches(r,where));if(orderBy){const [k,d]=Object.entries(orderBy)[0];a.sort((x,y)=>(x[k]>y[k]?1:x[k]<y[k]?-1:0)*(d==='desc'?-1:1));}return a.slice(0,take||1)[0]||null;}),
      findMany:({where={},orderBy,take}={})=>this.read(()=>{let a=rows().filter(r=>this.matches(r,where));if(orderBy){const [k,d]=Object.entries(orderBy)[0];a.sort((x,y)=>(x[k]>y[k]?1:x[k]<y[k]?-1:0)*(d==='desc'?-1:1));}return a.slice(0,take??a.length);}),
      count:({where={}}={})=>this.read(()=>rows().filter(r=>this.matches(r,where)).length),
      create:({data})=>this.write(()=>{const record={...data};if(modelKeys[table]==='id')record.id=record.id??Math.max(0,...rows().map(r=>r.id||0))+1;const t=now();if(table!=='setting')record.createdAt=record.createdAt||t;if(['agent','caseFile','operation'].includes(table))record.updatedAt=t;if(table==='dispatchNotice')record.sentAt=record.sentAt||t;if(table==='serviceShift')record.startedAt=record.startedAt||t;if(table==='recruitmentTicket')record.status=record.status||'OUVERT';if(table==='application')record.status=record.status||'EN_ATTENTE';if(table==='agent'){record.status=record.status||'ACTIF';record.recruitedAt=record.recruitedAt||t;}if(table==='caseFile'){record.status=record.status||'OUVERT';record.participants=record.participants??'';record.suspects=record.suspects??'';record.information=record.information??'';record.timeline=record.timeline??'';}if(table==='operation'){record.status=record.status||'PLANIFIEE';record.participants=record.participants??'';}if(table==='warrant')record.status=record.status||'EN_ATTENTE';unique(record);rows().push(record);return record;}),
      update:({where,data})=>this.write(()=>{const r=rows().find(x=>this.matches(x,where));if(!r)throw Object.assign(new Error(`Record not found in ${table}`),{code:'P2025'});const updated={...r,...data};if(['agent','caseFile','operation'].includes(table))updated.updatedAt=now();unique(updated,r);Object.assign(r,updated);return r;}),
      upsert:({where,create,update})=>this.write(()=>{const r=rows().find(x=>this.matches(x,where));if(r){const updated={...r,...update};if(table==='setting')updated.value=update.value;unique(updated,r);Object.assign(r,updated);return r;}const record={...create};if(modelKeys[table]==='id')record.id=record.id??Math.max(0,...rows().map(x=>x.id||0))+1;if(table==='dispatchAttendance')record.updatedAt=now();unique(record);rows().push(record);return record;}),
      delete:({where})=>this.write(()=>{const i=rows().findIndex(r=>this.matches(r,where));if(i<0)throw Object.assign(new Error(`Record not found in ${table}`),{code:'P2025'});return rows().splice(i,1)[0];}),
      deleteMany:({where={}}={})=>this.write(()=>{const old=rows().length;this.data[table]=rows().filter(r=>!this.matches(r,where));return {count:old-this.data[table].length};})
    };
  }
  async $transaction(operations){return Promise.all(operations);}
  async $disconnect(){await this.ready;await this.queue;}
}
module.exports={JsonDatabase};
