"use client";
import { useRef, useState } from "react";

export default function Page() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const handlePlay = async () => {
    setErr(null);
    const el = audioRef.current;
    if (!el) return;

    // รองรับทั้ง mp3 และ wav (เลือก wav เป็น default)
    el.src = "/audio/win/win1.wav?" + Date.now();
    el.load();

    try {
      await el.play();
    } catch (e: unknown) {
      if (e instanceof Error) {
        setErr(e.message);
        console.error(e);
      } else {
        setErr("เล่นเสียงไม่ได้");
        console.error(e);
      }
    }
  };

  return (
    <div style={{ padding: 16 }}>
      <p>test</p>

      <audio
        ref={audioRef}
        preload="auto"
        onError={() => setErr("ไฟล์เสียงโหลดไม่สำเร็จ (อาจ path ผิดหรือไม่รองรับ)")}
      >
        {/* รองรับหลายฟอร์แมต */}
        <source src="/sound/test.mp3" type="audio/mpeg" />
        <source src="/sound/test.wav" type="audio/wav" />
      </audio>

      <button
        onClick={handlePlay}
        style={{
          padding: "8px 16px",
          background: "#4CAF50",
          color: "#fff",
          border: "none",
          borderRadius: "4px",
          cursor: "pointer",
          marginTop: 8,
        }}
      >
        เล่นเสียง
      </button>

      {err && (
        <div style={{ marginTop: 8, color: "#b91c1c" }}>
          Error: {err}
        </div>
      )}

      <div style={{ marginTop: 8, fontSize: 12, color: "#555" }}>
        รองรับ MP3?:{" "}
        {typeof Audio !== "undefined"
          ? new Audio().canPlayType("audio/mpeg") || "(unknown)"
          : "n/a"}
        <br />
        รองรับ WAV?:{" "}
        {typeof Audio !== "undefined"
          ? new Audio().canPlayType("audio/wav") || "(unknown)"
          : "n/a"}
      </div>
    </div>
  );
}