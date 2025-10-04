export const ROCK = 0, PAPER = 1, SCISSORS = 2 as const;
export type Move = 0|1|2;

const beat = (m: Move) => ((m + 1) % 3) as Move;
const argmax = (a: number[]) => a.indexOf(Math.max(...a));
const softmax = (a: number[]) => {
  const mx = Math.max(...a), exps = a.map(v => Math.exp(v - mx));
  const s = exps.reduce((x,y)=>x+y,0); return exps.map(v=>v/s);
};

export class SmartRPS {
  // ---------- พารามิเตอร์ ----------
  private decay = 0.9;                    // ← ถ่วงน้ำหนัก (ลืมอดีต)
  private minSupport = 2;                  // ← ค่าหลักฐานขั้นต่ำ
  private mixWeights = { bias: 0.2, first: 0.35, reactive: 0.35, cycle: 0.1 };

  // ---------- ตัวนับ (ที่ถามหาทั้งหมดอยู่นี่) ----------
  // 1) Bias รวม: P(opp=R/P/S)
  private bias: number[] = [1,1,1];

  // 2) First-order: P(opp_next | opp_prev)
  private first: number[][] = [[1,1,1],[1,1,1],[1,1,1]];

  // 3) Reactive-model: P(opp_next | our_prev)
  private reactive: number[][] = [[1,1,1],[1,1,1],[1,1,1]];

  // 4) ใช้ history เพื่อตรวจ cycle
  private oppHist: Move[] = [];
  private ourHist: Move[] = [];

  // เรียกทุกตาหลังทราบผลจริง -> อัปเดตสถิติตามที่ขอ
  observe(opp: Move, ours: Move) {
    // decay ทั้งหมด (ถ่วงน้ำหนักเหตุการณ์ล่าสุดมากกว่า)
    this.bias = this.bias.map(x => x * this.decay);
    this.first = this.first.map(r => r.map(x => x * this.decay));
    this.reactive = this.reactive.map(r => r.map(x => x * this.decay));

    // อัปเดต Bias
    this.bias[opp] += 1;

    // อัปเดต First-order (ต้องมี opp_prev)
    if (this.oppHist.length > 0) {
      const prevO = this.oppHist[this.oppHist.length - 1];
      this.first[prevO][opp] += 1;
    }

    // อัปเดต Reactive (ต้องมี our_prev)
    if (this.ourHist.length > 0) {
      const prevU = this.ourHist[this.ourHist.length - 1];
      this.reactive[prevU][opp] += 1;
    }

    this.oppHist.push(opp); this.ourHist.push(ours);
    if (this.oppHist.length > 100) { this.oppHist.shift(); this.ourHist.shift(); }
  }

  // ทำนายแจกแจง P(opp_next) = Blend(Bias, First, Reactive, Cycle)
  private predictOpp(): { p:number[], entropy:number } {
    const eps = 1e-9, sum = (a:number[]) => a.reduce((x,y)=>x+y,0) + eps;

    // Bias
    const pbias = this.bias.map(x => x / sum(this.bias));
    const wBias = Math.min(sum(this.bias), this.minSupport) / this.minSupport;

    // First-order
    let pfirst = [1/3,1/3,1/3], wFirst = 0;
    if (this.oppHist.length > 0) {
      const row = this.first[this.oppHist.at(-1)!];
      const s = sum(row); pfirst = row.map(x=>x/s);
      wFirst = Math.min(s, this.minSupport) / this.minSupport;
    }

    // Reactive
    let preact = [1/3,1/3,1/3], wReact = 0;
    if (this.ourHist.length > 0) {
      const row = this.reactive[this.ourHist.at(-1)!];
      const s = sum(row); preact = row.map(x=>x/s);
      wReact = Math.min(s, this.minSupport) / this.minSupport;
    }

    // Cycle detector (k = 2..4)
    let pcycle = [1/3,1/3,1/3], wCycle = 0;
    for (let k=4; k>=2; k--) {
      if (this.oppHist.length >= k+1) {
        const seg = this.oppHist.slice(-k);
        const prev = this.oppHist.slice(-(k+1), -1);
        if (seg.every((v,i)=>v===prev[i])) {
          const next = seg[0] as Move; pcycle = [0,0,0]; pcycle[next] = 1; wCycle = 1; break;
        }
      }
    }

    // Blend (ที่คุณถามถึงตรงนี้): ผสมทั้ง 1–4 แล้ว softmax ให้เรียบ
    const w = this.mixWeights;
    const mix = [0,0,0].map((_,i)=>
      (w.bias*wBias)*pbias[i] +
      (w.first*wFirst)*pfirst[i] +
      (w.reactive*wReact)*preact[i] +
      (w.cycle*wCycle)*pcycle[i]
    );
    const p = softmax(mix);

    // ความไม่มั่นใจ (entropy) เพื่อ “ถอยไป Nash” ถ้า p กระจายมาก
    const entropy = -p.map(x=>x>0? x*Math.log2(x):0).reduce((a,b)=>a+b,0); // 0..~1.58
    return { p, entropy };
  }

  // สั่งตัดสินใจพร้อม fallback Nash (สุ่ม 1/3) ถ้า “ไม่มั่นใจ”
  decide(): Move {
    const { p, entropy } = this.predictOpp();
    if (entropy > 1.5) {
      return [ROCK, PAPER, SCISSORS][Math.floor(Math.random()*3)] as Move; // Nash
    } else {
      const oppLikely = argmax(p) as Move;
      return beat(oppLikely); // best response
    }
  }

  // (ออปชัน) ให้ UI/debug ดูน้ำหนัก / พจน์ที่ผสม
  debug() { return { bias:this.bias, first:this.first, reactive:this.reactive, oppHist:this.oppHist }; }
}
