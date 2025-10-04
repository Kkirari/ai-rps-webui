"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { AlgoRPS, ROCK, PAPER, SCISSORS, ACTION_NAMES, type Move } from "@/lib/rps-algo";

type Phase = "idle" | "countdown" | "reveal";
type ApiHands = { gesture?: string; hand?: string };
type ApiResp = { status?: string; updated_at?: number; hands?: ApiHands[] };

const API_URL = process.env.NEXT_PUBLIC_RPS_API ?? "http://127.0.0.1:5000/rps";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ====== ★ เสียง: ตั้งค่า path ที่นี่ ======
const VOICE_COMBO_BASE = "/audio/combos";
const VOICE_EXT = ".wav";

// หมายเหตุ: ตั้งให้สอดคล้องชื่อเพื่ออ่านง่าย — WIN = คุณชนะเกม, LOSE = AI ชนะเกม
const VOICE_GAME_LOSE: string[] = [
  "/audio/win/win1.wav",
  "/audio/win/win2.wav",
  "/audio/win/win3.wav",
];
const VOICE_GAME_WIN: string[] = [
  "/audio/lose/lose1.wav",
  "/audio/lose/lose2.wav",
  "/audio/lose/lose3.wav",
  "/audio/lose/lose4.wav",
];

// ====== Audio Refs & Helpers ======
const stopAudio = (a?: HTMLAudioElement | null) => {
  if (!a) return;
  try {
    a.pause();
    a.currentTime = 0;
  } catch {}
};

// map gesture string -> Move (undefined = Unknown)
const gestureToMove = (g?: string): Move | undefined => {
  if (!g) return undefined;
  const s = g.toLowerCase();
  if (s.startsWith("rock") || s === "ค้อน") return ROCK as Move;
  if (s.startsWith("paper") || s === "กระดาษ") return PAPER as Move;
  if (s.startsWith("scissors") || s === "กรรไกร") return SCISSORS as Move;
  return undefined;
};

const emoji = (g?: string | Move) => {
  if (typeof g === "number") return ["🪨","📄","✂️"][g];
  const t = (g ?? "").toString().toLowerCase();
  return t.startsWith("rock") ? "🪨" : t.startsWith("paper") ? "📄" : t.startsWith("scissors") ? "✂️" : "❓";
};

function judge(agentMove: Move, humanMove: Move): number {
  if (agentMove === humanMove) return 0;
  if ((agentMove + 1) % 3 === humanMove) return -1; // human wins
  return 1; // agent wins
}

// ★ helper: แปลง Move เป็น H/P/S สำหรับชื่อไฟล์
function moveToLetter(m: Move): "H" | "P" | "S" {
  return m === ROCK ? "H" : m === PAPER ? "P" : "S";
}

export default function RPS_Game_Loop() {
  const agent = useMemo(() => new AlgoRPS(), []);
  const [phase, setPhase] = useState<Phase>("idle");
  const [count, setCount] = useState<number | null>(null);

  // คะแนนเกม: w = AI ชนะ, l = Human ชนะ, d = เสมอ
  const [score, setScore] = useState({ w: 0, d: 0, l: 0 });
  const maxWins = 3;
  const bestOf = maxWins * 2 - 1; // 5
  const gameOver = score.w === maxWins || score.l === maxWins;

  // รอบที่เท่าไหร่
  const [round, setRound] = useState(0);

  // realtime preview from API (poll every 1s)
  const [preview, setPreview] = useState<{ gesture?: string; hand?: string; ts?: number }>({});
  const liveMoveRef = useRef<Move | undefined>(undefined);
  const pollRef = useRef<NodeJS.Timeout | null>(null);

  // result of the last round
  const [last, setLast] = useState<{ humanText?: string; humanMove?: Move; agentMove?: Move; msg?: string; r?: -1|0|1 }>({});

  // control
  const [running, setRunning] = useState(false);
  const runRef = useRef(0); // ใช้ยกเลิกงาน async

  // ===== ช่องเสียง 2 ช่อง (เพื่อกันเสียงซ้อน) =====
  const comboAudioRef = useRef<HTMLAudioElement | null>(null);
  const gameOverAudioRef = useRef<HTMLAudioElement | null>(null);

  const playCombo = (url?: string) => {
    if (!url) return;
    // หยุดเสียง combo เดิมก่อนเสมอ
    stopAudio(comboAudioRef.current);
    const a = new Audio(url);
    comboAudioRef.current = a;
    a.currentTime = 0;
    a.play().catch(() => {});
  };

  const playGameOver = (url?: string) => {
    if (!url) return;
    // หยุดทั้ง combo และ gameover เดิมก่อน กันซ้อน
    stopAudio(comboAudioRef.current);
    stopAudio(gameOverAudioRef.current);
    const a = new Audio(url);
    gameOverAudioRef.current = a;
    a.currentTime = 0;
    a.play().catch(() => {});
  };

  // ===== Realtime polling every 1s =====
  useEffect(() => {
    let mounted = true;
    async function tick() {
      try {
        const r = await fetch(API_URL, { cache: "no-store" });
        const data: ApiResp = await r.json();
        const hands = Array.isArray(data?.hands) ? data.hands : [];
        const pick = hands.find((h) => h?.hand === "Right") ?? hands[0];
        const g = pick?.gesture ?? "Unknown";
        if (mounted) {
          setPreview({ gesture: g, hand: pick?.hand ?? "-", ts: data?.updated_at });
          liveMoveRef.current = gestureToMove(g);
        }
      } catch {
        if (mounted) {
          setPreview({ gesture: "Unknown", hand: "-", ts: undefined });
          liveMoveRef.current = undefined;
        }
      }
    }
    tick();
    pollRef.current = setInterval(tick, 1000);
    return () => {
      mounted = false;
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  async function playOneRound(myRun: number) {
    setRound((r) => r + 1);

    // 1) นับ 1..5
    setPhase("countdown");
    for (let i = 1; i <= 5; i++) {
      setCount(i);
      await sleep(1000);
      if (myRun !== runRef.current) return;
    }
    setCount(null);

    // 2) snapshot ณ ตอนสิ้นสุดการนับ
    const humanMove = liveMoveRef.current;
    const humanText = humanMove !== undefined ? ACTION_NAMES[humanMove] : "Unknown";
    if (myRun !== runRef.current) return;

    if (humanMove === undefined) {
      setLast({ humanText, msg: "Unknown – รอบนี้ไม่คิดคะแนน", r: 0 });
      setPhase("reveal");
      await sleep(2000);
      return;
    }

    // 3) ตัดสินผล + อัปเดตคะแนน
    const agentMove = agent.decide();
    const r = judge(agentMove, humanMove);
    agent.observe(humanMove, agentMove);

    setLast({
      humanText,
      humanMove,
      agentMove,
      r,
      msg: r === -1 ? "You WIN! 🎉" : r === 0 ? "Draw 🤝" : "You LOSE! 😔",
    });

    setScore((s) => ({
      w: s.w + (r === 1 ? 1 : 0),
      d: s.d + (r === 0 ? 1 : 0),
      l: s.l + (r === -1 ? 1 : 0),
    }));

    setPhase("reveal");

    // ★ ตรวจว่าตานี้จะทำให้ "จบเกม" หรือไม่ — ถ้าจบเกมอย่าเล่นเสียง combo (กันชน)
    const hh = moveToLetter(humanMove);
    const aa = moveToLetter(agentMove);
    const willGameOver =
      (r === 1  && score.w + 1 === maxWins) ||   // AI จะครบแต้มชนะ
      (r === -1 && score.l + 1 === maxWins);     // คุณจะครบแต้มชนะ

    if (!willGameOver) {
      playCombo(`${VOICE_COMBO_BASE}/${hh}to${aa}${VOICE_EXT}`);
    }

    await sleep(2500);
  }

  // วนลูปอัตโนมัติจนมีผู้ชนะ 3 เกม หรือกดหยุด
  useEffect(() => {
    if (!running) return;
    const myRun = ++runRef.current;

    (async () => {
      while (myRun === runRef.current && !gameOver) {
        await playOneRound(myRun);
        if (myRun !== runRef.current) return;
      }
      setPhase("idle");
      setRunning(false);
    })();

    return () => {
      runRef.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, gameOver]);

  function startGame() {
    if (running || gameOver) return;
    setLast({});
    setPhase("idle");
    setRunning(true);
  }

  function stopGame() {
    runRef.current++;
    setRunning(false);
    setPhase("idle");
    setCount(null);
    // ★ หยุดเสียงทั้งหมดเมื่อกดหยุด
    stopAudio(comboAudioRef.current);
    stopAudio(gameOverAudioRef.current);
  }

  function resetGame() {
    stopGame();
    agent.reset();
    setScore({ w: 0, d: 0, l: 0 });
    setLast({});
    setRound(0);
    // ★ กันลืม — หยุดเสียงอีกชั้น
    stopAudio(comboAudioRef.current);
    stopAudio(gameOverAudioRef.current);
  }

  // ★ เล่นเสียงสุ่มเมื่อ "จบเกม" — หยุดเสียง combo ก่อนเสมอ กันซ้อน
  useEffect(() => {
    if (!gameOver) return;
    const humanWin = score.l === maxWins; // คุณชนะเมื่อคะแนน L ครบ
    const arr = humanWin ? VOICE_GAME_WIN : VOICE_GAME_LOSE;
    if (arr.length > 0) {
      const pick = arr[Math.floor(Math.random() * arr.length)];
      playGameOver(pick);
    }
  }, [gameOver]); // eslint-disable-line

  // cleanup เมื่อ component ถูกถอด
  useEffect(() => {
    return () => {
      stopAudio(comboAudioRef.current);
      stopAudio(gameOverAudioRef.current);
    };
  }, []);

  // ===== UI helpers =====
  const countdownLeft = count ? 6 - count : null;
  const progressPct = count ? Math.min(100, Math.max(0, (count / 5) * 100)) : 0;
  const statusText = gameOver
    ? score.w === maxWins
      ? "🤖 AI ชนะเกมนี้"
      : "🎉 คุณชนะเกมนี้"
    : running
      ? phase === "countdown"
        ? "กำลังนับ…"
        : phase === "reveal"
          ? "กำลังแสดงผล…"
          : "กำลังรอรอบถัดไป"
      : "พร้อมเริ่ม";

  // ★ เลือกแอนิเมชันตามผลรอบ
  const humanAnim =
    last.r === -1 ? "pop-strong" : last.r === 0 ? "pop" : ""; // คนชนะ = เด้งแรง, เสมอ = เด้งเบา
  const agentAnim =
    last.r === 1 ? "pop-strong spin-short" : last.r === 0 ? "pop" : ""; // AI ชนะ = เด้งแรง + หมุนสั้น, เสมอ = เด้งเบา

  // ★ สถิติเพิ่มเติม
  const totalPlayed = score.w + score.l + score.d;
  const humanWinRate = totalPlayed ? Math.round((score.l / totalPlayed) * 100) : 0;
  const aiWinRate = totalPlayed ? Math.round((score.w / totalPlayed) * 100) : 0;

  return (
    <div className="relative">
      <div className="max-w-xl mx-auto bg-gradient-to-b from-white to-slate-50 rounded-2xl p-6 border border-slate-200 shadow-sm">
        {/* Header / Status */}
        <div className="text-center mb-4">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-100 text-slate-600 text-xs">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            Realtime API (อัปเดตทุก 1 วิ)
          </div>
          <div className="mt-2 text-xl font-semibold text-slate-800">{statusText}</div>
        </div>

        {/* Round + Best-of */}
        <div className="flex items-center justify-center gap-2 mb-4">
          <div className="px-3 py-1 rounded-lg bg-indigo-50 text-indigo-700 text-sm font-medium">
            Round {Math.max(1, round || 1)} <span className="text-indigo-400">/ Best of {bestOf}</span>
          </div>
          <div className="px-3 py-1 rounded-lg bg-slate-100 text-slate-700 text-xs">
            First to {maxWins} wins
          </div>
        </div>

        {/* Live API preview */}
        <div className="flex items-center justify-center gap-3 mb-5">
          <div className="text-4xl">{emoji(preview.gesture)}</div>
          <div className="text-slate-700">
            <div className="text-lg font-medium">
              {preview.gesture ?? "Unknown"}{preview.hand ? ` • ${preview.hand}` : ""}
            </div>
            <div className="text-xs text-slate-400">{preview.ts ? `ts: ${preview.ts}` : "—"}</div>
          </div>
        </div>

        {/* Countdown Block */}
        {phase === "countdown" && (
          <div className="mb-6 rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between mb-2">
              <div className="text-sm font-medium text-slate-600">นับถอยหลัง</div>
              <div className="text-xs text-slate-400">รอบที่ {Math.max(1, round)}</div>
            </div>
            <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
              <div className="h-2 bg-indigo-500 transition-all duration-300" style={{ width: `${progressPct}%` }} />
            </div>
            <div className="mt-3 flex items-center justify-between">
              <div className="text-6xl font-black tracking-tight tabular-nums leading-none select-none">
                {countdownLeft ?? "-"}
              </div>
              <div className="text-right">
                <div className="text-xs text-slate-500">นับ: {count ?? 0}/5</div>
                <div className="text-xs text-slate-400">เตรียมออกค้อน/กระดาษ/กรรไกร</div>
              </div>
            </div>
          </div>
        )}

        {/* Scoreboard */}
        <div className="grid grid-cols-3 gap-3 mb-6">
          <div className="text-center p-3 rounded-xl bg-emerald-50 border border-emerald-100">
            <div className="text-2xl font-bold text-emerald-600">{score.l}</div>
            <div className="text-xs text-emerald-700">Your Wins</div>
          </div>
          <div className="text-center p-3 rounded-xl bg-slate-50 border border-slate-100">
            <div className="text-2xl font-bold text-slate-600">{score.d}</div>
            <div className="text-xs text-slate-700">Draws</div>
          </div>
          <div className="text-center p-3 rounded-xl bg-slate-100 border border-slate-200">
            <div className="text-2xl font-bold text-slate-700">{score.w}</div>
            <div className="text-xs text-slate-800">AI Wins</div>
          </div>
        </div>

        {/* Reveal last result */}
        {phase === "reveal" && (
          <div className="bg-white rounded-xl p-4 mb-6 border border-slate-200">
            <div className="grid grid-cols-3 gap-4 items-center">
              <div className="text-center">
                <div className={`text-4xl mb-1 ${humanAnim}`}>
                  {last.humanMove !== undefined ? emoji(last.humanMove) : "❓"}
                </div>
                <div className="text-xs text-slate-500">{last.humanText ?? "Unknown"}</div>
              </div>
              <div className="text-center text-lg font-medium">
                {last.msg ?? "—"}
              </div>
              <div className="text-center">
                <div className={`text-4xl mb-1 ${agentAnim}`}>
                  {last.agentMove !== undefined ? emoji(last.agentMove) : "🤖"}
                </div>
                <div className="text-xs text-slate-500">
                  {last.agentMove !== undefined ? ACTION_NAMES[last.agentMove] : "—"}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Controls */}
        <div className="flex items-center justify-center gap-3">
          <button
            onClick={startGame}
            disabled={running || gameOver}
            className={`px-6 py-3 rounded-full font-medium transition ${
              running || gameOver
                ? "bg-slate-200 text-slate-500 cursor-not-allowed"
                : "bg-emerald-500 text-white hover:bg-emerald-600"
            }`}
          >
            เริ่ม
          </button>
          <button
            onClick={stopGame}
            disabled={!running}
            className={`px-6 py-3 rounded-full font-medium transition ${
              !running
                ? "bg-slate-200 text-slate-500 cursor-not-allowed"
                : "bg-slate-300 hover:bg-slate-400 text-slate-800"
            }`}
          >
            หยุด
          </button>
          <button
            onClick={resetGame}
            className="px-6 py-3 rounded-full font-medium bg-slate-200 hover:bg-slate-300 text-slate-700 transition"
          >
            รีเซ็ต
          </button>
        </div>
      </div>

      {/* ★ Modal: สรุปหลังจบเกม */}
      {gameOver && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/40 px-4">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-xl p-6">
            <div className="text-center mb-4">
              <div className="text-2xl font-bold">
                {score.l === maxWins ? "🎉 คุณชนะเกมนี้!" : "🤖 AI ชนะเกมนี้"}
              </div>
              <div className="text-sm text-slate-500">Best of {bestOf} • First to {maxWins}</div>
            </div>

            <div className="grid grid-cols-3 gap-3 mb-4">
              <div className="text-center p-3 rounded-xl bg-emerald-50 border border-emerald-100">
                <div className="text-xl font-bold text-emerald-600">{score.l}</div>
                <div className="text-xs text-emerald-700">Your Wins</div>
              </div>
              <div className="text-center p-3 rounded-xl bg-slate-50 border border-slate-100">
                <div className="text-xl font-bold text-slate-600">{score.d}</div>
                <div className="text-xs text-slate-700">Draws</div>
              </div>
              <div className="text-center p-3 rounded-xl bg-slate-100 border border-slate-200">
                <div className="text-xl font-bold text-slate-700">{score.w}</div>
                <div className="text-xs text-slate-800">AI Wins</div>
              </div>
            </div>

            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-sm text-slate-700 mb-5">
              <div>รวมรอบที่คิดคะแนน: {totalPlayed}</div>
              <div>อัตราชนะคุณ: {humanWinRate}% • อัตราชนะ AI: {aiWinRate}%</div>
            </div>

            <div className="flex items-center justify-center gap-3">
              <button
                onClick={() => { resetGame(); startGame(); }}
                className="px-5 py-3 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white font-medium"
              >
                เล่นใหม่
              </button>
              <button
                onClick={resetGame}
                className="px-5 py-3 rounded-full bg-slate-200 hover:bg-slate-300 text-slate-800 font-medium"
              >
                ปิด
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ★ แทรก CSS keyframes สำหรับแอนิเมชัน */}
      <style jsx>{`
        @keyframes pop {
          0% { transform: scale(1); }
          30% { transform: scale(1.15); }
          100% { transform: scale(1); }
        }
        @keyframes popStrong {
          0% { transform: scale(1) rotate(0deg); }
          25% { transform: scale(1.25) rotate(0deg); }
          100% { transform: scale(1) rotate(0deg); }
        }
        @keyframes spinShort {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(20deg); }
        }
        .pop { animation: pop 300ms ease-out; }
        .pop-strong { animation: popStrong 450ms ease-out; }
        .spin-short { animation: spinShort 450ms ease-out; }
      `}</style>
    </div>
  );
}
