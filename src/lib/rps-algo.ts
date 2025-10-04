// src/lib/rps-algo.ts
export const ROCK = 0, PAPER = 1, SCISSORS = 2 as const;
export type Move = 0|1|2;
export const ACTION_NAMES = ["ROCK","PAPER","SCISSORS"] as const;

const beat    = (m: Move) => ((m + 1) % 3) as Move;   // ชนะ m
const loseTo  = (m: Move) => ((m + 2) % 3) as Move;   // แพ้ให้ m
const uniform = (): number[] => [1/3, 1/3, 1/3];
const normalize = (p:number[]) => { const s = p.reduce((a,b)=>a+b,0)||1; return p.map(x=>x/s); };
const entropy = (p:number[]) => -p.reduce((h,x)=> (x>0? h+x*Math.log2(x):h), 0); // 0..~1.585

export function judge(agent: Move, human: Move): 1|0|-1 {
  if (agent === human) return 0;
  if ((agent===ROCK && human===SCISSORS) ||
      (agent===PAPER && human===ROCK)   ||
      (agent===SCISSORS && human===PAPER)) return 1;
  return -1;
}

/* ---------- DETECTORS ---------- */

// WSLS (พฤติกรรมมนุษย์คลาสสิก)
function predictWSLS(lastHuman?: Move, lastAgent?: Move, lastResult?: 1|0|-1) {
  if (lastHuman===undefined || lastAgent===undefined || lastResult===undefined)
    return { p: uniform(), conf: 0 };
  let p = [1/3,1/3,1/3], conf = 0;
  if (lastResult === -1) {               // human ชนะ → ชอบ "ซ้ำ"
    p = [0,0,0]; p[lastHuman] = 0.85; for (let i=0;i<3;i++) if (i!==lastHuman) p[i]=0.075; conf=0.8;
  } else if (lastResult === 1) {         // human แพ้ → เปลี่ยนไป "ชนะเรา"
    const next = beat(lastAgent); p=[0,0,0]; p[next]=0.75; for (let i=0;i<3;i++) if (i!==next) p[i]=0.125; conf=0.7;
  } else {                               // เสมอ → เปลี่ยนเล็กน้อย
    const c1=beat(lastHuman), c2=loseTo(lastHuman); p=[0,0,0]; p[c1]=0.45; p[c2]=0.45; p[lastHuman]=0.10; conf=0.5;
  }
  return { p, conf };
}

// Repeat model (sticky/aversion จากสตรีค + ผลล่าสุด)
function predictRepeatModel(humanHist: Move[], lastResult?: 1|0|-1) {
  if (humanHist.length===0) return { p: uniform(), conf: 0 };
  const last = humanHist.at(-1)!;
  let streak = 1; for (let i=humanHist.length-2;i>=0;i--){ if(humanHist[i]===last) streak++; else break; }

  const p = [1/3,1/3,1/3]; let conf = 0;
  if (streak>=2) {
    if (lastResult===-1) { p[last]=0.9; for(let i=0;i<3;i++) if(i!==last) p[i]=0.05; conf=0.85; }   // ชนะแล้วซ้ำ
    else if (lastResult===1){ p[last]*=0.25; p[beat(last)]*=1.6; p[loseTo(last)]*=1.2; conf=0.75; normalize(p); }
    else { p[last]*=0.5; conf=0.55; normalize(p); }
  } else if (streak===1) { p[last]*=0.7; conf=0.4; normalize(p); }
  else return { p: uniform(), conf: 0 };
  return { p: normalize(p), conf };
}

// Loop 3 ชิ้น (ตาม/ทวนเข็ม)
function predictLoop(h: Move[]) {
  if (h.length<3) return { p: uniform(), conf: 0 };
  const a=h[h.length-3], b=h[h.length-2], c=h[h.length-1];
  if (!(a!==b && b!==c && a!==c)) return { p: uniform(), conf: 0 };
  const cw = b===beat(a) && c===beat(b);
  const ccw= b===loseTo(a) && c===loseTo(b);
  if (!cw && !ccw) return { p: uniform(), conf: 0 };
  const next = cw? beat(c) : loseTo(c);
  const p=[0.05,0.05,0.05]; p[next]=0.85; let conf=0.7;

  if (h.length>=6){
    const x=h.slice(-6);
    const ok=(x[1]===beat(x[0]) && x[2]===beat(x[1]) && x[4]===beat(x[3]) && x[5]===beat(x[4])) ||
             (x[1]===loseTo(x[0]) && x[2]===loseTo(x[1]) && x[4]===loseTo(x[3]) && x[5]===loseTo(x[4]));
    if(ok) conf=0.95;
  }
  return { p, conf };
}

// NEW: Copycat detector — opp_next ≈ beat(our_prev)
function predictCopycat(humanHist: Move[], agentHist: Move[]) {
  if (agentHist.length===0 || humanHist.length===0) return { p: uniform(), conf: 0 };
  // วัดย้อนหลัง 3–5 ตา ว่ามีกี่ครั้งที่ human_t == beat(our_{t-1})
  const look = Math.min(agentHist.length, humanHist.length, 5);
  let match = 0, trials = 0;
  for (let i=1; i<look; i++){
    if (humanHist[humanHist.length-i] === beat(agentHist[agentHist.length-i-1])) match++;
    trials++;
  }
  if (trials===0) return { p: uniform(), conf: 0 };

  const ratio = match / trials; // 0..1
  if (ratio < 0.6) return { p: uniform(), conf: 0 };

  const next = beat(agentHist.at(-1)!); // ถ้า copycat ต่อไปจะเล่นที่ชนะเราอีก
  const p=[0.1,0.1,0.1]; p[next]=0.7;
  return { p, conf: Math.min(1, 0.6 + 0.4*ratio) }; // conf ~ 0.6–1.0
}

// NEW: Double-on-Rock — สอง ROCK ติดกัน → ถัดไปเป็น P/S สูง
function predictDoubleRock(h: Move[]) {
  if (h.length<2) return { p: uniform(), conf: 0 };
  const a=h.at(-1)!, b=h.at(-2)!;
  if (a===ROCK && b===ROCK){
    const p=[0.0, 0.5, 0.5]; // opp_next ≈ PAPER/SCISSORS
    return { p, conf: 0.9 };
  }
  return { p: uniform(), conf: 0 };
}

/* ---------- POLICY (blend + fallback) ---------- */
export class AlgoRPS {
  private humanHist: Move[] = [];
  private agentHist: Move[] = [];
  private lastResult?: 1|0|-1;

  // น้ำหนักฐาน (จะคูณกับ conf ของแต่ละ detector)
  private wWSLS   = 0.6;
  private wRepeat = 0.5;
  private wLoop   = 0.5;
  private wCopy   = 0.6;
  private wDrock  = 0.7;

  private entropyNash = 1.5;

  decide(): Move {
    // ตาแรก: bias ว่า opp=ROCK บ่อย → เราเล่น PAPER เลย
    if (this.humanHist.length === 0) return PAPER;

    const wsls = predictWSLS(this.humanHist.at(-1), this.agentHist.at(-1), this.lastResult);
    const rep  = predictRepeatModel(this.humanHist, this.lastResult);
    const loop = predictLoop(this.humanHist);
    const cpy  = predictCopycat(this.humanHist, this.agentHist);
    const drock= predictDoubleRock(this.humanHist);

    const w1 = this.wWSLS * wsls.conf;
    const w2 = this.wRepeat * rep.conf;
    const w3 = this.wLoop   * loop.conf;
    const w4 = this.wCopy   * cpy.conf;
    const w5 = this.wDrock  * drock.conf;

    let p=[0,0,0];
    for (let i=0;i<3;i++) p[i] = w1*wsls.p[i] + w2*rep.p[i] + w3*loop.p[i] + w4*cpy.p[i] + w5*drock.p[i];
    if (w1+w2+w3+w4+w5 === 0) p = uniform(); else p = normalize(p);

    // ถ้าไม่มั่นใจมาก → Paper surprise fallback (เอนเข้า PAPER)
    if (entropy(p) > this.entropyNash) {
      const playDist = [0.275, 0.45, 0.275]; // เราจะ “เลือกท่า” ด้วย dist นี้
      const r = Math.random();
      if (r < playDist[0]) return ROCK;
      if (r < playDist[0]+playDist[1]) return PAPER;
      return SCISSORS;
    }

    // ปกติ: ทาย opp แล้วเล่นท่าที่ชนะมัน
    const oppLikely = p.indexOf(Math.max(...p)) as Move;
    return beat(oppLikely);
  }

  observe(human: Move, agent: Move) {
    this.humanHist.push(human);
    this.agentHist.push(agent);
    this.lastResult = judge(agent, human);
    if (this.humanHist.length > 50) { this.humanHist.shift(); this.agentHist.shift(); }
  }

  reset() {
    this.humanHist = [];
    this.agentHist = [];
    this.lastResult = undefined;
  }
}
