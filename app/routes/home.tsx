import type { Route } from "./+types/home";
import { json } from "@remix-run/node";
import { useEffect, useMemo, useRef, useState } from "react";

/* =========================================================
   META
========================================================= */
export function meta({}: Route.MetaArgs) {
  const title = "All Workout Drills | Free HIIT Timer, Tabata and EMOM Planner";
  const description =
    "Clean HIIT timer with Tabata and EMOM presets, warmup and cooldown options, gentle audio cues, and simple drill ideas. Mobile friendly and fast.";
  const url = "https://allworkoutdrills.com/";
  return [
    { title },
    { name: "description", content: description },
    {
      name: "keywords",
      content: [
        "hiit timer",
        "tabata timer",
        "emom timer",
        "interval timer",
        "workout drills",
        "home workouts",
        "bodyweight workout",
        "running drills",
        "jump rope timer",
        "boxing timer",
      ].join(", "),
    },
    { name: "robots", content: "index,follow,max-image-preview:large" },
    { property: "og:title", content: title },
    { property: "og:description", content: description },
    { property: "og:type", content: "website" },
    { property: "og:url", content: url },
    { property: "og:image", content: `${url}og-image.jpg` },
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:title", content: title },
    { name: "twitter:description", content: description },
    { rel: "canonical", href: url },
    { name: "theme-color", content: "#f97316" },
  ];
}

/* =========================================================
   LOADER
========================================================= */
export function loader() {
  return json({ nowISO: new Date().toISOString() });
}

/* =========================================================
   UI PRIMITIVES
========================================================= */
function toNumber(v: string) {
  const n = parseFloat(v.replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}

const Card = ({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) => (
  <div
    className={`rounded-xl border border-orange-200 bg-white p-4 shadow-sm ${className}`}
  >
    {children}
  </div>
);

const Field = ({
  label,
  children,
  hint,
}: {
  label: string;
  children: React.ReactNode;
  hint?: string;
}) => (
  <label className="block">
    <div className="text-sm font-medium text-orange-900">{label}</div>
    <div className="mt-1">{children}</div>
    {hint ? <div className="mt-1 text-xs text-orange-700">{hint}</div> : null}
  </label>
);

const NumberInput = ({
  value,
  onChange,
  min,
  max,
  step = 1,
  disabled = false,
}: {
  value: number | string;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
}) => (
  <input
    type="number"
    value={value}
    min={min}
    max={max}
    step={step}
    onChange={(e) => onChange(toNumber(e.target.value))}
    disabled={disabled}
    className="w-full rounded-lg border border-orange-300 px-3 py-2 text-orange-900 focus:outline-none focus:ring-2 focus:ring-orange-300"
  />
);

/* =========================================================
   TIMER - FIXED WORK DURATION + ROUND DISPLAY
========================================================= */

type Mode = "tabata" | "emom";
type PhaseType = "warmup" | "work" | "rest" | "emom" | "cooldown";
type Segment = { type: PhaseType; seconds: number; label: string };

function useSoftBeep(enabled: boolean, baseVolume = 0.18) {
  const ctxRef = useRef<AudioContext | null>(null);
  const enabledRef = useRef(enabled);

  // keep latest enabled value in a ref so beeps react instantly
  useEffect(() => {
    enabledRef.current = enabled;
  }, [enabled]);

  const ensureCtx = () => {
    if (!ctxRef.current) {
      ctxRef.current = new (window.AudioContext ||
        (window as any).webkitAudioContext)();
    }
    if (ctxRef.current.state === "suspended") {
      ctxRef.current.resume().catch(() => {});
    }
  };

  const toneMap: Record<PhaseType | "ready" | "end", number> = {
    warmup: 480,
    work: 680,
    rest: 520,
    emom: 620,
    cooldown: 420,
    ready: 560,
    end: 360,
  };

  function beep(kind: PhaseType | "ready" | "end", ms = 160) {
    if (!enabledRef.current) return; // <-- read latest value here
    try {
      ensureCtx();
      const ctx = ctxRef.current!;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = "triangle";
      osc.frequency.value = toneMap[kind] ?? 560;

      const now = ctx.currentTime;
      const dur = Math.max(0.05, ms / 1000);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(baseVolume, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    } catch {
      /* ignore */
    }
  }

  return { beep };
}

function formatClock(totalSec: number) {
  const s = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, "0")}`;
}

function PhaseBar({
  value,
  max,
  phase,
}: {
  value: number;
  max: number;
  phase: PhaseType | "ready";
}) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  const color =
    phase === "work"
      ? "bg-orange-500"
      : phase === "rest"
        ? "bg-teal-500"
        : phase === "warmup"
          ? "bg-yellow-400"
          : phase === "cooldown"
            ? "bg-blue-500"
            : "bg-gray-500";
  return (
    <div className="h-2 w-full rounded bg-orange-100">
      <div className={`h-2 rounded ${color}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

function Timer() {
  const [mode, setMode] = useState<Mode>("tabata");
  const [soundOn, setSoundOn] = useState(true);
  const [countInTime, setCountInTime] = useState(3);
  const [warmup, setWarmup] = useState(10);
  const [work, setWork] = useState(20);
  const [rest, setRest] = useState(10);
  const [rounds, setRounds] = useState(8);
  const [cooldown, setCooldown] = useState(0);
  const [emomMinutes, setEmomMinutes] = useState(12);
  const [emomCues, setEmomCues] = useState(true);

  const [plan, setPlan] = useState<Segment[]>([]);
  const [idx, setIdx] = useState(0);
  const [left, setLeft] = useState(0);
  const [prepLeft, setPrepLeft] = useState(0);
  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [completedRounds, setCompletedRounds] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [finished, setFinished] = useState(false);

  const planRef = useRef<Segment[]>([]);
  const idxRef = useRef(0);
  const leftRef = useRef(0);
  const prepRef = useRef(0);
  const runningRef = useRef(false);
  const pausedRef = useRef(false);
  const timeoutRef = useRef<NodeJS.Timeout | null>(null);
  const activeConfig = useRef<any | null>(null);

  const { beep } = useSoftBeep(soundOn, 0.16);

  /* ---------- Load / Save Settings ---------- */
  useEffect(() => {
    try {
      const raw = localStorage.getItem("allworkoutdrills.hiit.v5");
      if (raw) {
        const s = JSON.parse(raw);
        if (s.mode) setMode(s.mode);
        if (typeof s.soundOn === "boolean") setSoundOn(s.soundOn);
        if (Number.isFinite(s.countInTime)) setCountInTime(s.countInTime);
        if (Number.isFinite(s.warmup)) setWarmup(s.warmup);
        if (Number.isFinite(s.work)) setWork(s.work);
        if (Number.isFinite(s.rest)) setRest(s.rest);
        if (Number.isFinite(s.rounds)) setRounds(Math.max(1, s.rounds));
        if (Number.isFinite(s.cooldown)) setCooldown(s.cooldown);
        if (Number.isFinite(s.emomMinutes))
          setEmomMinutes(Math.max(1, s.emomMinutes));
        if (typeof s.emomCues === "boolean") setEmomCues(s.emomCues);
      }
    } catch {}
  }, []);

  useEffect(() => {
    const payload = {
      mode,
      soundOn,
      countInTime,
      warmup,
      work,
      rest,
      rounds,
      cooldown,
      emomMinutes,
      emomCues,
    };
    localStorage.setItem("allworkoutdrills.hiit.v5", JSON.stringify(payload));
  }, [
    mode,
    soundOn,
    countInTime,
    warmup,
    work,
    rest,
    rounds,
    cooldown,
    emomMinutes,
    emomCues,
  ]);

  /* ---------- Sync Refs ---------- */
  useEffect(() => {
    planRef.current = plan;
    idxRef.current = idx;
    leftRef.current = left;
    prepRef.current = prepLeft;
    runningRef.current = running;
    pausedRef.current = paused;
  });

  /* ---------- Build Plan ---------- */
  function buildPlan(cfg: any): Segment[] {
    const out: Segment[] = [];
    if (cfg.warmup > 0)
      out.push({ type: "warmup", seconds: cfg.warmup, label: "Warmup" });

    if (cfg.mode === "emom") {
      for (let m = 1; m <= cfg.emomMinutes; m++)
        out.push({ type: "emom", seconds: 60, label: `Minute ${m}` });
    } else {
      for (let i = 1; i <= cfg.rounds; i++) {
        out.push({ type: "work", seconds: cfg.work, label: `Work Round ${i}` });
        if (cfg.rest > 0 && (i < cfg.rounds || cfg.cooldown > 0))
          out.push({
            type: "rest",
            seconds: cfg.rest,
            label: `Rest Round ${i}`,
          });
      }
    }

    if (cfg.cooldown > 0)
      out.push({ type: "cooldown", seconds: cfg.cooldown, label: "Cooldown" });
    return out;
  }

  /* ---------- Start ---------- */
  function start() {
    if (finished) setFinished(false);
    if (timeoutRef.current) clearTimeout(timeoutRef.current);

    const cfg = {
      mode,
      warmup,
      work,
      rest,
      rounds: Math.max(1, rounds),
      cooldown,
      emomMinutes: Math.max(1, emomMinutes),
      emomCues,
      countInTime,
    };
    activeConfig.current = cfg;

    const p = buildPlan(cfg);
    if (!p.length) return;

    setPlan(p);
    setIdx(0);
    setLeft(p[0].seconds);
    setPrepLeft(countInTime > 0 ? countInTime : 0);
    setElapsed(0);
    setCompletedRounds(0);
    setRunning(true);
    setPaused(false);
    runningRef.current = true;
    pausedRef.current = false;
    beep("ready", 140);
  }

  /* ---------- Pause / Reset ---------- */
  function togglePause() {
    if (!running) return;
    const next = !paused;
    setPaused(next);
    pausedRef.current = next;
  }

  function reset() {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    setRunning(false);
    setPaused(false);
    setIdx(0);
    setPlan([]);
    setLeft(0);
    setPrepLeft(0);
    setCompletedRounds(0);
    setElapsed(0);
    setFinished(false);
    runningRef.current = false;
    pausedRef.current = false;
    activeConfig.current = null;
  }

  /* ---------- Timer Loop ---------- */
  useEffect(() => {
    if (!running) return;
    if (timeoutRef.current) clearTimeout(timeoutRef.current);

    const tick = () => {
      if (!runningRef.current || pausedRef.current) {
        timeoutRef.current = setTimeout(tick, 200);
        return;
      }

      timeoutRef.current = setTimeout(() => {
        if (!runningRef.current || pausedRef.current) return;

        // Prep phase
        if (prepRef.current > 0) {
          const nextPrep = prepRef.current - 1;
          prepRef.current = nextPrep;
          setPrepLeft(nextPrep);
          setElapsed((e) => e + 1);

          if (nextPrep === 0) {
            const cur = planRef.current[idxRef.current];
            if (cur) beep(cur.type, 150);
          } else beep("ready", 100);

          tick();
          return;
        }

        const curIdx = idxRef.current;
        const p = planRef.current;
        const cur = p[curIdx];
        if (!cur) return;

        if (leftRef.current <= 0) {
          if (cur.type === "work" || cur.type === "emom")
            setCompletedRounds((r) => r + 1);

          if (curIdx < p.length - 1) {
            const nxt = p[curIdx + 1];
            idxRef.current = curIdx + 1;
            leftRef.current = nxt.seconds;
            setIdx(curIdx + 1);
            setLeft(nxt.seconds);
            beep(nxt.type, 140);
            tick();
          } else {
            beep("end", 220);
            setLeft(0);
            setFinished(true);
            setRunning(false);
            runningRef.current = false;
            pausedRef.current = false;
            if (timeoutRef.current) clearTimeout(timeoutRef.current);
          }
        } else {
          const nextLeft = leftRef.current - 1;
          leftRef.current = nextLeft;
          setLeft(nextLeft);
          setElapsed((e) => e + 1);

          const frozen = activeConfig.current;
          if (
            cur.type === "emom" &&
            frozen?.emomCues &&
            (nextLeft === 30 || nextLeft === 10)
          )
            beep("emom", 90);
          if (nextLeft <= 3) beep(cur.type, 90);

          tick();
        }
      }, 1000);
    };

    tick();
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, [running]);

  /* ---------- Derived State ---------- */
  const cur = plan[idx];
  const inPrep = prepLeft > 0;
  const phase = finished ? "end" : inPrep ? "ready" : (cur?.type ?? "ready");
  const progress = finished
    ? 1
    : inPrep
      ? (countInTime - prepLeft) / countInTime
      : cur
        ? (cur.seconds - left) / cur.seconds
        : 0;

  const showingConfig = running
    ? activeConfig.current || {}
    : {
        warmup,
        work,
        rest,
        rounds,
        cooldown,
        countInTime,
        emomMinutes,
        emomCues,
      };

  /* ---------- UI ---------- */
  return (
    <Card className="bg-orange-50/20 p-6 md:p-8 text-center">
      {/* Time */}
      <div className="text-8xl md:text-9xl font-extrabold text-orange-900 leading-none select-none">
        {formatClock(inPrep ? prepLeft : left)}
      </div>

      {/* Label */}
      <div
        className={`mt-2 text-2xl md:text-3xl font-semibold ${
          phase === "work" || phase === "emom"
            ? "text-orange-600"
            : phase === "rest"
              ? "text-teal-600"
              : phase === "warmup"
                ? "text-yellow-600"
                : phase === "cooldown"
                  ? "text-blue-600"
                  : "text-orange-700"
        }`}
      >
        {finished
          ? "🎉 Congrats - Workout Complete!"
          : inPrep
            ? "Get Ready..."
            : (cur?.label ?? "Ready")}
      </div>

      {/* Circle */}
      <div className="relative mx-auto my-6 w-40 h-40 md:w-48 md:h-48">
        <svg viewBox="0 0 100 100" className="w-full h-full rotate-[-90deg]">
          <circle
            cx="50"
            cy="50"
            r="45"
            stroke="#ffe8d4"
            strokeWidth="10"
            fill="none"
          />
          <circle
            cx="50"
            cy="50"
            r="45"
            stroke={
              phase === "work" || phase === "emom"
                ? "#fb923c"
                : phase === "rest"
                  ? "#14b8a6"
                  : phase === "warmup"
                    ? "#facc15"
                    : phase === "cooldown"
                      ? "#3b82f6"
                      : "#9ca3af"
            }
            strokeWidth="10"
            strokeLinecap="round"
            strokeDasharray="283"
            strokeDashoffset={283 - 283 * Math.min(1, progress)}
            fill="none"
            className="transition-all duration-700 ease-linear"
          />
        </svg>
      </div>

      {/* Info */}
      {mode === "tabata" ? (
        <div className="text-lg text-orange-800 font-medium">
          Rounds Completed: {completedRounds}/{showingConfig.rounds}
        </div>
      ) : (
        <div className="text-lg text-blue-800 font-medium">
          Minutes Completed: {completedRounds}/{showingConfig.emomMinutes}
        </div>
      )}
      <div className="text-sm text-orange-700 mt-1">
        Total Elapsed: {formatClock(elapsed)}
      </div>

      {/* Controls */}
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        {!running ? (
          <button
            onClick={start}
            className="rounded-full bg-orange-600 px-6 py-3 text-lg font-semibold text-white shadow-lg hover:bg-orange-700"
          >
            {finished ? "Restart" : "Start"}
          </button>
        ) : (
          <button
            onClick={togglePause}
            className="rounded-full bg-white border border-orange-400 px-6 py-3 text-lg font-semibold text-orange-800 shadow-sm"
          >
            {paused ? "Resume" : "Pause"}
          </button>
        )}
        <button
          onClick={reset}
          className="rounded-full bg-white border border-orange-300 px-6 py-3 text-lg font-semibold text-orange-800"
        >
          Reset
        </button>
      </div>

      {/* Settings */}
      <div
        className={`mt-8 border-t border-orange-200 pt-6 text-left max-w-xl mx-auto transition-opacity ${
          running ? "opacity-60 pointer-events-none" : "opacity-100"
        }`}
      >
        <h3 className="font-semibold text-orange-900 mb-3 text-center">
          Timer Settings
        </h3>

        {running && (
          <div className="text-center text-sm text-gray-600 mb-4 italic">
            ⚙️ Settings are locked while the timer is running.
          </div>
        )}

        <div className="flex justify-center gap-3 mb-4 text-sm">
          {(["tabata", "emom"] as Mode[]).map((m) => (
            <button
              key={m}
              onClick={() => setMode(m)}
              disabled={running}
              className={`px-4 py-2 rounded-lg ${
                mode === m
                  ? "bg-orange-600 text-white"
                  : "bg-white border border-orange-300 text-orange-800"
              } ${running ? "opacity-50 cursor-not-allowed" : ""}`}
            >
              {m.toUpperCase()}
            </button>
          ))}
        </div>

        {mode === "tabata" ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Warmup (sec)">
              <NumberInput
                value={showingConfig.warmup}
                onChange={setWarmup}
                min={0}
                disabled={running}
              />
            </Field>
            <Field label="Work (sec)">
              <NumberInput
                value={showingConfig.work}
                onChange={setWork}
                min={1}
                disabled={running}
              />
            </Field>
            <Field label="Rest (sec)">
              <NumberInput
                value={showingConfig.rest}
                onChange={setRest}
                min={0}
                disabled={running}
              />
            </Field>
            <Field label="Rounds">
              <NumberInput
                value={showingConfig.rounds}
                onChange={(n) => setRounds(Math.max(1, n))}
                min={1}
                disabled={running}
              />
            </Field>
            <Field label="Cooldown (sec)">
              <NumberInput
                value={showingConfig.cooldown}
                onChange={setCooldown}
                min={0}
                disabled={running}
              />
            </Field>
            <Field label="Start Delay (sec)">
              <NumberInput
                value={showingConfig.countInTime}
                onChange={setCountInTime}
                min={0}
                max={30}
                disabled={running}
              />
            </Field>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Warmup (sec)">
              <NumberInput
                value={showingConfig.warmup}
                onChange={setWarmup}
                min={0}
                disabled={running}
              />
            </Field>
            <Field label="EMOM Minutes">
              <NumberInput
                value={showingConfig.emomMinutes}
                onChange={(n) => setEmomMinutes(Math.max(1, n))}
                min={1}
                disabled={running}
              />
            </Field>
            <Field label="Cooldown (sec)">
              <NumberInput
                value={showingConfig.cooldown}
                onChange={setCooldown}
                min={0}
                disabled={running}
              />
            </Field>
            <Field label="Start Delay (sec)">
              <NumberInput
                value={showingConfig.countInTime}
                onChange={setCountInTime}
                min={0}
                max={30}
                disabled={running}
              />
            </Field>
            <label className="flex items-center gap-2 mt-2">
              <input
                type="checkbox"
                checked={showingConfig.emomCues}
                onChange={(e) => setEmomCues(e.target.checked)}
                disabled={running}
              />
              Mid/End Beep Cues
            </label>
          </div>
        )}

        <div className="mt-5 flex justify-center gap-5 text-sm">
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              checked={soundOn}
              onChange={(e) => setSoundOn(e.target.checked)}
              disabled={running}
            />
            Sound
          </label>
        </div>
      </div>
    </Card>
  );
}

/* =========================================================
   PAGE
========================================================= */
export default function Home({ loaderData: { nowISO } }: Route.ComponentProps) {
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        name: "All Workout Drills",
        url: "https://allworkoutdrills.com/",
        description:
          "Free HIIT timer with Tabata and EMOM presets, simple drill ideas, and gentle audio cues. Beginner and advanced friendly.",
      },
      {
        "@type": "FAQPage",
        mainEntity: [
          {
            "@type": "Question",
            name: "How should a beginner pick work and rest times?",
            acceptedAnswer: {
              "@type": "Answer",
              text: "Start with short sessions. Try 20 seconds work and 30 to 40 seconds rest for 6 to 10 minutes total. Reduce rest slowly as fitness improves.",
            },
          },
          {
            "@type": "Question",
            name: "What is the difference between Tabata and EMOM?",
            acceptedAnswer: {
              "@type": "Answer",
              text: "Tabata uses fixed 20 seconds work and 10 seconds rest for 8 rounds. EMOM starts a set at the top of each minute. Both can be adjusted for your level.",
            },
          },
          {
            "@type": "Question",
            name: "Do warmup and cooldown actually run in the timer?",
            acceptedAnswer: {
              "@type": "Answer",
              text: "Yes. If you set warmup or cooldown above zero they are added before and after the main block. The phase bar and audio cues reflect these phases.",
            },
          },
          {
            "@type": "Question",
            name: "Can I use the timer for running, jump rope, or boxing?",
            acceptedAnswer: {
              "@type": "Answer",
              text: "Yes. Set work for the effort part and rest for easy pace or shadowboxing resets. EMOM works well for technique sets that start each minute.",
            },
          },
          {
            "@type": "Question",
            name: "How many HIIT days per week is safe?",
            acceptedAnswer: {
              "@type": "Answer",
              text: "Two to four days per week works for most. Leave recovery time between hard days. Add easy walking and mobility on other days.",
            },
          },
        ],
      },
    ],
  };

  return (
    <main className="bg-orange-50/20 text-orange-900">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <div className="w-full border-b border-orange-100 bg-orange-50/40">
        <div className="mx-auto max-w-7xl px-4 py-2 text-sm text-orange-700">
          Free workout tools • Last updated{" "}
          {new Date(nowISO).toLocaleDateString()}
        </div>
      </div>
      <section className="mx-auto max-w-7xl px-4 py-8">
        <div className="grid gap-6 md:grid-cols-2 md:items-center">
          <div className="space-y-4">
            <h1 className="text-3xl font-extrabold tracking-tight">
              Train Anywhere with a Clean HIIT Timer
            </h1>
            <p className="text-base text-orange-800">
              Use Tabata or EMOM presets, add warmup or cooldown, and follow a
              single color phase bar. Soft audio cues keep focus without being
              harsh.
            </p>
            <div className="flex flex-wrap gap-2">
              <a
                href="#timer"
                className="rounded-lg border border-orange-300 bg-white px-4 py-2 text-orange-800 shadow-sm hover:bg-orange-100"
              >
                Start HIIT Timer
              </a>
              <a
                href="#categories"
                className="rounded-lg border border-orange-300 bg-white px-4 py-2 text-orange-800 shadow-sm hover:bg-orange-100"
              >
                Drill Ideas
              </a>
            </div>
          </div>
          <Card>
            <h2 className="text-base font-semibold text-orange-900">
              At a Glance
            </h2>
            <ul className="mt-2 grid gap-2 text-sm text-orange-800 sm:grid-cols-2">
              <li>• Tabata and EMOM modes</li>
              <li>• Warmup and cooldown options</li>
              <li>• Single phase color bar</li>
              <li>• Gentle triangle beeps</li>
            </ul>
          </Card>
        </div>
      </section>
      <section id="timer" className="mx-auto max-w-7xl px-4 py-8 scroll-mt-16">
        <Timer />
      </section>

      <div className="mt-12 max-w-3xl mx-auto text-orange-900">
        <h2 className="text-2xl font-bold text-center mb-6">
          How to Use the HIIT Timer
        </h2>

        <div className="space-y-6 text-base leading-relaxed text-orange-800">
          <p>
            The <strong>All Workout Drills HIIT Timer</strong> makes interval
            training simple for
            <strong> Tabata</strong>, <strong>EMOM</strong>, and other workout
            styles. It’s fast, mobile-friendly, and includes warmup, cooldown,
            and soft audio cues for smooth transitions during any home or gym
            workout.
          </p>

          <Card className="bg-white/80">
            <h3 className="text-lg font-semibold text-orange-900 mb-2">
              1. Choose Your Mode
            </h3>
            <p>
              Select between <strong>Tabata</strong> or <strong>EMOM</strong> at
              the top of the settings panel. Tabata alternates work and rest
              intervals, such as <em>20 seconds on / 10 seconds off</em>, while
              EMOM starts a new set <em>Every Minute On the Minute</em>-perfect
              for weightlifting, skill drills, or endurance pacing.
            </p>
          </Card>

          <Card className="bg-white/80">
            <h3 className="text-lg font-semibold text-orange-900 mb-2">
              2. Adjust the Timer Settings
            </h3>
            <ul className="list-disc list-inside space-y-1">
              <li>
                <strong>Warmup:</strong> Optional light prep before the first
                round.
              </li>
              <li>
                <strong>Work:</strong> Active effort phase (pushups, burpees,
                sprints).
              </li>
              <li>
                <strong>Rest:</strong> Short recovery between intervals.
              </li>
              <li>
                <strong>Rounds:</strong> Number of times to repeat work and rest
                phases.
              </li>
              <li>
                <strong>Cooldown:</strong> Easy finish for stretching or slow
                movement.
              </li>
              <li>
                <strong>Start Delay:</strong> Adds a short countdown so you can
                get ready.
              </li>
            </ul>
          </Card>

          <Card className="bg-white/80">
            <h3 className="text-lg font-semibold text-orange-900 mb-2">
              3. Start, Pause, or Reset Anytime
            </h3>
            <p>
              Press <strong>Start</strong> to begin. A countdown will play if
              you set a start delay. The timer uses soft triangle beeps to
              signal transitions, ensuring clear cues without harsh sounds. Use{" "}
              <strong>Pause</strong> to take a break or <strong>Reset</strong>{" "}
              to restart your chosen workout.
            </p>
          </Card>

          <Card className="bg-white/80">
            <h3 className="text-lg font-semibold text-orange-900 mb-2">
              4. Follow the Visual Cues
            </h3>
            <p>
              The circular progress bar changes color to indicate each phase:
              <span className="text-orange-600 font-semibold"> orange</span> for
              work,
              <span className="text-teal-600 font-semibold"> teal</span> for
              rest,
              <span className="text-yellow-500 font-semibold"> yellow</span> for
              warmup, and
              <span className="text-blue-600 font-semibold"> blue</span> for
              cooldown. Watch the color and pace yourself accordingly.
            </p>
          </Card>

          <Card className="bg-white/80">
            <h3 className="text-lg font-semibold text-orange-900 mb-2">
              5. EMOM Tips
            </h3>
            <p>
              EMOM mode is great for strength and technique work. A new set
              begins at the start of each minute, with optional beeps at{" "}
              <strong>30 seconds</strong> and <strong>10 seconds</strong>{" "}
              remaining to keep pace. Great for jump rope, kettlebell circuits,
              or bodyweight conditioning.
            </p>
          </Card>

          <Card className="bg-white/80">
            <h3 className="text-lg font-semibold text-orange-900 mb-2">
              6. Automatic Saving
            </h3>
            <p>
              All your preferences-mode, rounds, work time, and sound
              settings-are saved automatically in your browser. The next time
              you open the page, your setup will be exactly as you left it.
            </p>
          </Card>

          <Card className="bg-white/80">
            <h3 className="text-lg font-semibold text-orange-900 mb-2">
              7. Training Recommendations
            </h3>
            <ul className="list-disc list-inside space-y-1">
              <li>Beginners: 20 sec work / 30 sec rest for 6–8 rounds.</li>
              <li>Intermediate: 30 sec work / 15 sec rest for 8–10 rounds.</li>
              <li>Advanced: 40 sec work / 10 sec rest for 10+ rounds.</li>
              <li>
                HIIT 2–4 times weekly with full rest days between sessions.
              </li>
              <li>Include warmup and cooldown to reduce injury risk.</li>
            </ul>
          </Card>

          <p className="text-base text-orange-800">
            Whether you’re training for <strong>home fitness</strong>,{" "}
            <strong>running intervals</strong>, <strong>boxing drills</strong>,
            or <strong>strength conditioning</strong>, this free HIIT timer
            provides an easy, accurate way to stay on track. No login, no
            ads-just focus and train.
          </p>
        </div>
      </div>

      <section id="categories" className="mx-auto max-w-7xl px-4 py-8">
        <h2 className="text-xl font-bold text-orange-900">Quick Drill Ideas</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[
            {
              title: "Full Body HIIT",
              desc: "Squats, pushups, mountain climbers. 20 on 20 off for 10 minutes.",
            },
            {
              title: "Jump Rope Sets",
              desc: "EMOM for 10 to 12 minutes. 40 seconds rope and 20 seconds rest.",
            },
            {
              title: "Boxing Footwork",
              desc: "Jab cross slip slip footwork. 30 on 30 off for 8 to 12 rounds.",
            },
            {
              title: "Run Intervals",
              desc: "Tempo 2 minutes and easy 1 minute. Repeat 6 to 10 times.",
            },
            {
              title: "Core Focus",
              desc: "Planks, dead bugs, side planks. 30 on 15 off for 8 rounds.",
            },
            {
              title: "Mobility Finish",
              desc: "Hip openers and thoracic twists. 60 on 15 off for 6 rounds.",
            },
          ].map((x) => (
            <Card key={x.title}>
              <h3 className="text-lg font-semibold text-orange-900">
                {x.title}
              </h3>
              <p className="text-sm text-orange-800">{x.desc}</p>
            </Card>
          ))}
        </div>
      </section>
      <section id="safety" className="mx-auto max-w-7xl px-4 py-8">
        <h2 className="text-xl font-bold text-orange-900">Form and Safety</h2>
        <ul className="mt-2 list-disc list-inside space-y-1 text-orange-800">
          <li>Warm up 3 to 5 minutes with easy movement.</li>
          <li>Keep a neutral spine and control each rep.</li>
          <li>Increase volume a little each week.</li>
          <li>Stop if you feel sharp pain or dizziness.</li>
        </ul>
      </section>

      <section
        id="training-overview"
        className="mx-auto max-w-7xl px-4 py-12 border-t border-orange-200 text-orange-900"
      >
        <h2 className="text-2xl font-bold mb-6 text-center">
          Full-Body Training Drills and Smart Timer Workouts
        </h2>

        <div className="max-w-4xl mx-auto space-y-6 text-base leading-relaxed text-orange-800">
          <p>
            The <strong>All Workout Drills HIIT Timer</strong> was built to go
            beyond just Tabata or EMOM workouts. It serves as a complete fitness
            companion for all types of movement, <strong>jump rope</strong>,{" "}
            <strong>jogging</strong>, <strong>running</strong>,{" "}
            <strong>walking</strong>, <strong>boxing</strong>,{" "}
            <strong>cycling</strong>, <strong>sports drills</strong>, and{" "}
            <strong>climbing endurance routines</strong>. Whether you train
            indoors, outdoors, or on the go, this timer helps structure every
            session with clear cues, balanced pacing, and efficient intervals
            that match your fitness goals.
          </p>

          <p>
            Interval training remains one of the most effective and
            time-efficient methods for improving cardiovascular endurance,
            muscular performance, and metabolic conditioning. With structured
            work and rest cycles, HIIT (High-Intensity Interval Training) can
            deliver significant health benefits in as little as 10–20 minutes
            per day. The All Workout Drills timer makes this process effortless
            by allowing athletes, beginners, and professionals to follow precise
            intervals without distraction.
          </p>

          <h3 className="text-xl font-semibold text-orange-900 mt-6">
            Why Structured Timers Improve Every Type of Training
          </h3>
          <p>
            Many athletes and casual exercisers struggle with pacing. A
            structured timer keeps you honest about work intensity and rest
            recovery. For beginners, it prevents overexertion; for advanced
            users, it keeps every interval focused and measurable. Whether
            you’re performing <strong>jump rope intervals</strong>,{" "}
            <strong>sprint sets</strong>, or <strong>boxing rounds</strong>, the
            timer removes guesswork and helps you maintain consistency across
            sessions.
          </p>

          <h3 className="text-xl font-semibold text-orange-900 mt-6">
            Timer Modes for All Training Styles
          </h3>
          <p>
            The platform offers two core timing systems: <strong>Tabata</strong>{" "}
            and <strong>EMOM (Every Minute On the Minute)</strong>. Both are
            adaptable to different fitness levels, equipment, and workout types.
          </p>
          <ul className="list-disc list-inside space-y-1">
            <li>
              <strong>Tabata Mode:</strong> Perfect for cardio-based or
              bodyweight-focused workouts. Typically 20 seconds of work followed
              by 10 seconds of rest for 8 rounds, but adjustable to any ratio.
              Works great for pushups, squats, kettlebell swings, burpees, or
              sprints.
            </li>
            <li>
              <strong>EMOM Mode:</strong> Great for structured strength
              training, circuit drills, and skill practice. Start a new set
              every minute and use remaining seconds for recovery. Ideal for
              barbell lifts, jump rope resets, or single-skill refinement.
            </li>
            <li>
              <strong>Warmup and Cooldown:</strong> Optional phases that help
              prevent injury, increase mobility, and improve recovery after each
              session.
            </li>
          </ul>

          <h3 className="text-xl font-semibold text-orange-900 mt-6">
            Training Categories and Example Drills
          </h3>
          <p>
            In upcoming updates, you’ll find structured{" "}
            <strong>training diagrams</strong> and{" "}
            <strong>visual drill guides</strong> for every major exercise
            category. Each will include timer presets, recommended intensity
            levels, and illustrated technique cues. Here’s what to expect:
          </p>

          <ul className="list-disc list-inside space-y-2">
            <li>
              <strong>Jump Rope Drills:</strong> Focus on coordination, rhythm,
              and cardiovascular endurance. Try alternating foot jumps, double
              unders, and side swings in 20-second bursts. The timer’s audio
              cues help maintain tempo and rest breaks.
            </li>
            <li>
              <strong>Jogging and Running Intervals:</strong> Use 30–60 seconds
              of high-intensity running followed by equal or shorter rest.
              Excellent for improving VO₂ max, pacing, and recovery speed for
              long-distance runners.
            </li>
            <li>
              <strong>Walking Workouts:</strong> Perfect for beginners or
              recovery days. Alternate brisk walking with slower strolls for
              heart health and steady fat burn. The timer ensures smooth
              transitions and consistency over longer durations.
            </li>
            <li>
              <strong>Sports-Specific Drills:</strong> Basketball sprints,
              soccer agility ladders, tennis footwork, or martial arts rounds,
              all benefit from structured time blocks. Using sound cues keeps
              focus on movement, not the clock.
            </li>
            <li>
              <strong>Climbing Endurance Sets:</strong> Time-based hangboard
              sessions or climbing intervals improve grip strength and recovery
              control. For example, 40 seconds hang, 20 seconds rest, repeat for
              6–10 rounds.
            </li>
            <li>
              <strong>Strength and Bodyweight Training:</strong> Combine
              pushups, lunges, pull-ups, and planks in timed circuits. The timer
              supports progressive overload by adjusting rounds or shortening
              rest time each week.
            </li>
          </ul>

          <h3 className="text-xl font-semibold text-orange-900 mt-6">
            Benefits of Consistent Interval Training
          </h3>
          <p>
            Interval-based workouts provide measurable progress and flexibility
            for all fitness levels. With the right timer structure, you can
            build endurance, speed, and balance without expensive equipment.
            Common benefits include:
          </p>
          <ul className="list-disc list-inside space-y-1">
            <li>Improved cardiovascular health and stamina.</li>
            <li>
              Increased metabolism and calorie burn during and after exercise.
            </li>
            <li>
              Better focus and motivation through short, achievable work
              periods.
            </li>
            <li>Time-efficient workouts that fit into any schedule.</li>
            <li>Reduced injury risk through built-in recovery intervals.</li>
          </ul>

          <h3 className="text-xl font-semibold text-orange-900 mt-6">
            How to Structure a Balanced Session
          </h3>
          <p>
            To get the most out of your training, balance your intensity phases
            with recovery periods that suit your fitness level. Beginners might
            use longer rest phases, while advanced athletes can increase work
            intervals or rounds gradually. Use the <strong>Start Delay</strong>{" "}
            for preparation, <strong>Warmup</strong> for mobility, and{" "}
            <strong>Cooldown</strong> for breathing and stretching.
          </p>

          <p>
            Example beginner Tabata: 20 seconds work / 20 seconds rest × 6
            rounds. Intermediate: 30 seconds work / 15 seconds rest × 8 rounds.
            Advanced: 40 seconds work / 10 seconds rest × 10 rounds.
          </p>

          <h3 className="text-xl font-semibold text-orange-900 mt-6">
            Cross-Training and Multi-Sport Benefits
          </h3>
          <p>
            Using one timer across multiple activities allows athletes to build
            a complete conditioning base. For example, combining HIIT sprint
            intervals with EMOM strength circuits helps runners gain power,
            while climbers and martial artists benefit from short, focused
            bursts of effort followed by measured recovery.
          </p>
          <p>
            The same logic applies to daily movement habits. Even walking or
            hiking can become more engaging with structured tempo changes. These
            small performance cues train your body to adapt quickly between
            speeds, mimicking the demands of sports and real-world activities.
          </p>

          <h3 className="text-xl font-semibold text-orange-900 mt-6">
            What’s Coming Next
          </h3>
          <p>
            The future of All Workout Drills includes fully illustrated guides
            for every drill category, <strong>jump rope fundamentals</strong>,{" "}
            <strong>run pacing charts</strong>, <strong>mobility flows</strong>,{" "}
            <strong>strength progressions</strong>, and{" "}
            <strong>climbing-specific endurance maps</strong>. Each will include
            timer presets, motion diagrams, and safety tips, making it easier
            for users to visualize and follow structured routines at home or in
            the gym.
          </p>
          <p>
            Every update will expand the site’s searchable workout library,
            helping users discover relevant routines through organic search,
            whether they’re looking for “10-minute HIIT for beginners,” “Tabata
            jump rope circuit,” or “running interval timer for endurance.”
          </p>

          <h3 className="text-xl font-semibold text-orange-900 mt-6">
            A Smarter Way to Train
          </h3>
          <p>
            The ultimate goal of this platform is to make training accessible,
            visual, and consistent. Whether you prefer simple bodyweight drills
            or complex sports programs, structured timing ensures progress. The
            timer adapts to your pace, just choose your mode, set your
            intervals, and start moving.
          </p>
          <p>
            With upcoming visual layouts for every exercise category, users will
            be able to switch between <strong>jump rope cardio maps</strong>,{" "}
            <strong>running split guides</strong>,{" "}
            <strong>sport agility flows</strong>, and{" "}
            <strong>climbing progression charts</strong>, all powered by the
            same clean, minimalist timer interface.
          </p>

          <p className="text-orange-900 font-medium mt-6">
            Train smarter, not longer. The All Workout Drills timer is your
            free, adaptable tool for every fitness level and every discipline,
            from walking and mobility to advanced conditioning and competitive
            performance.
          </p>
        </div>
      </section>
      <section
        id="workout-categories"
        className="mx-auto max-w-7xl px-4 py-12 border-t border-orange-200 text-orange-900"
      >
        <h2 className="text-2xl font-bold mb-6 text-center">
          Popular Workout Categories and Timer Presets
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 text-orange-800">
          {[
            {
              title: "Jump Rope Conditioning",
              desc: "Alternate 40 seconds rope with 20 seconds rest for 10 minutes. Builds endurance and coordination.",
            },
            {
              title: "Running Intervals",
              desc: "Use 1-minute sprint and 1-minute recovery cycles. Ideal for speed training and VO₂ efficiency.",
            },
            {
              title: "Bodyweight Tabata",
              desc: "20 seconds pushups, 10 seconds rest. Repeat 8 rounds for balanced strength and cardio.",
            },
            {
              title: "Boxing Rounds",
              desc: "3-minute work, 1-minute rest. Great for sparring or shadowboxing drills.",
            },
            {
              title: "Walking Intervals",
              desc: "Alternate fast and slow paces for 20 minutes. Perfect for daily cardio and recovery days.",
            },
            {
              title: "Climbing Endurance",
              desc: "Hangboard or wall intervals of 40s on, 20s off. Build grip and stamina safely.",
            },
          ].map((c) => (
            <Card key={c.title}>
              <h3 className="text-lg font-semibold text-orange-900">
                {c.title}
              </h3>
              <p className="text-sm text-orange-800">{c.desc}</p>
            </Card>
          ))}
        </div>
      </section>
      <section
        id="visual-drills"
        className="mx-auto max-w-7xl px-4 py-12 border-t border-orange-200 text-orange-900"
      >
        <h2 className="text-2xl font-bold mb-6 text-center">
          Visual Drills and Smart Timer Guides Coming Soon
        </h2>
        <p className="max-w-3xl mx-auto text-base leading-relaxed text-orange-800">
          Soon, every drill will include illustrated layouts showing exact form,
          posture, and timer sequence. Each guide will display active movement
          patterns for <strong>jump rope</strong>, <strong>running</strong>,
          <strong>boxing</strong>, <strong>mobility</strong>, and
          <strong>strength training</strong>. These will help users follow
          workouts visually, with synchronized timer phases and step-by-step
          instructions.
        </p>
      </section>

      <section id="faq" className="mx-auto max-w-7xl px-4 py-8">
        <h2 className="text-xl font-bold text-orange-900">
          Frequently Asked Questions
        </h2>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <Card>
            <h3 className="font-semibold text-orange-900">
              Why only one progress bar
            </h3>
            <p className="text-sm text-orange-800 mt-1">
              A single bar removes confusion. The color shows the current phase.
              Orange for work, teal for rest, yellow for warmup, blue for
              cooldown.
            </p>
          </Card>
          <Card>
            <h3 className="font-semibold text-orange-900">
              Are the beeps softer now
            </h3>
            <p className="text-sm text-orange-800 mt-1">
              Yes. The timer uses triangle tones and a fade out envelope so they
              feel light and not harsh. Volume remains steady so you can hear
              cues in a busy room.
            </p>
          </Card>
          <Card>
            <h3 className="font-semibold text-orange-900">
              Do warmup and cooldown run for both modes
            </h3>
            <p className="text-sm text-orange-800 mt-1">
              Yes. If set above zero they are added before and after the main
              block in Tabata and EMOM. The bar color and labels reflect each
              phase.
            </p>
          </Card>
          <Card>
            <h3 className="font-semibold text-orange-900">
              What do EMOM cues do
            </h3>
            <p className="text-sm text-orange-800 mt-1">
              EMOM mode beeps at 30 and 10 seconds left in each minute when
              enabled. This helps pace reps and resets.
            </p>
          </Card>
        </div>
      </section>
      <footer className="border-t border-orange-200 bg-orange-50/20 py-5 text-center text-sm text-orange-700">
        © {new Date().getFullYear()} All Workout Drills • Free HIIT and
        exercise tools
      </footer>
    </main>
  );
}
