import React, { useEffect, useRef, useState, useCallback } from "react";
import {
  Volume2,
  VolumeX,
  Sparkles,
  Maximize2,
  Minimize2,
  X,
  Radio,
  Eye,
  Activity,
  Smile,
  Brain,
  MessageSquare,
  Wand2,
} from "lucide-react";

export type HologramMood = "idle" | "listening" | "thinking" | "speaking" | "happy" | "surprised";
export type HologramTheme = "cyan" | "amber" | "violet" | "emerald";

interface HolographicAIFaceProps {
  mood?: HologramMood;
  isListening?: boolean;
  isSpeaking?: boolean;
  isThinking?: boolean;
  audioAnalyser?: AnalyserNode | null;
  onInteract?: (phrase: string) => void;
  className?: string;
  size?: "sm" | "md" | "lg" | "chamber";
  showHud?: boolean;
  interactive?: boolean;
  variant?: "floating" | "docked" | "chamber";
  mode?: "floating" | "docked" | "fullscreen";
  onClose?: () => void;
  title?: string;
}

const THEME_CONFIGS: Record<
  HologramTheme,
  {
    primary: string;
    secondary: string;
    accent: string;
    glow: string;
    bgGlow: string;
    halo: string;
    label: string;
  }
> = {
  cyan: {
    primary: "#00f0ff",
    secondary: "#0077b6",
    accent: "#90e0ef",
    glow: "rgba(0, 240, 255, 0.4)",
    bgGlow: "rgba(0, 240, 255, 0.08)",
    halo: "rgba(0, 240, 255, 0.25)",
    label: "AURA Cyan",
  },
  amber: {
    primary: "#fbbf24",
    secondary: "#d97706",
    accent: "#fde68a",
    glow: "rgba(251, 191, 36, 0.4)",
    bgGlow: "rgba(251, 191, 36, 0.08)",
    halo: "rgba(251, 191, 36, 0.25)",
    label: "SOLARIS Gold",
  },
  violet: {
    primary: "#c084fc",
    secondary: "#7e22ce",
    accent: "#f472b6",
    glow: "rgba(192, 132, 252, 0.4)",
    bgGlow: "rgba(192, 132, 252, 0.08)",
    halo: "rgba(192, 132, 252, 0.25)",
    label: "NEO Violet",
  },
  emerald: {
    primary: "#34d399",
    secondary: "#059669",
    accent: "#6ee7b7",
    glow: "rgba(52, 211, 153, 0.4)",
    bgGlow: "rgba(52, 211, 153, 0.08)",
    halo: "rgba(52, 211, 153, 0.25)",
    label: "SYNAPSE Matrix",
  },
};

export const HolographicAIFace: React.FC<HolographicAIFaceProps> = ({
  mood: controlledMood,
  isListening = false,
  isSpeaking = false,
  isThinking = false,
  audioAnalyser = null,
  onInteract,
  className = "",
  size = "md",
  showHud = true,
  interactive = true,
  variant = "docked",
  onClose,
  title = "AURA HOLOGRAPHIC AI",
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [theme, setTheme] = useState<HologramTheme>("cyan");
  const [isFullscreen, setIsFullscreen] = useState(variant === "chamber");
  const [internalMood, setInternalMood] = useState<HologramMood>("idle");
  const [lastSpeechNotice, setLastSpeechNotice] = useState<string>("Hello! How can I help you today?");
  const [audioFeedbackLevel, setAudioFeedbackLevel] = useState<number>(0);
  const [viewMode, setViewMode] = useState<"photorealistic" | "wireframe">("photorealistic");

  // Derive effective mood
  const activeMood: HologramMood = controlledMood
    ? controlledMood
    : isSpeaking
    ? "speaking"
    : isThinking
    ? "thinking"
    : isListening
    ? "listening"
    : internalMood;

  // Biology Simulation State Refs
  const stateRef = useRef({
    // Gaze and tracking
    targetGazeX: 0,
    targetGazeY: 0,
    currentGazeX: 0,
    currentGazeY: 0,
    headYaw: 0,
    headPitch: 0,
    // Blinking kinematics
    blinkProgress: 0, // 0 = open, 1 = fully closed
    isBlinking: false,
    blinkSpeed: 0.12,
    nextBlinkTime: Date.now() + 2500,
    doubleBlinkPending: false,
    // Saccades
    nextSaccadeTime: Date.now() + 1000,
    saccadeJitterX: 0,
    saccadeJitterY: 0,
    // Breathing & Idle dynamics
    breathPhase: 0,
    mouthOpen: 0, // 0 to 1
    mouthWidth: 0.5,
    smileLevel: 0, // 0 to 1
    eyebrowRaise: 0, // -1 (furrow) to 1 (raise)
    pupilDilation: 0.65, // 0.4 to 0.9
    // Particles
    particles: Array.from({ length: 48 }, () => ({
      x: (Math.random() - 0.5) * 260,
      y: (Math.random() - 0.5) * 320,
      z: Math.random() * 120 + 20,
      vx: (Math.random() - 0.5) * 0.4,
      vy: (Math.random() - 0.5) * 0.4,
      size: Math.random() * 2 + 0.8,
      alpha: Math.random() * 0.7 + 0.2,
    })),
    // Halo rotation
    haloAngle: 0,
    scanlineY: 0,
    pulse: 0,
    clickRippleRadius: 0,
    clickRippleAlpha: 0,
  });

  // Mouse move tracking
  const handleMouseMove = useCallback((e: MouseEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;

    const nx = Math.max(-1, Math.min(1, (e.clientX - cx) / (rect.width / 2)));
    const ny = Math.max(-1, Math.min(1, (e.clientY - cy) / (rect.height / 2)));

    stateRef.current.targetGazeX = nx;
    stateRef.current.targetGazeY = ny;
  }, []);

  // Click interaction: Winks, smiles, or acknowledges
  const handleFaceClick = () => {
    if (!interactive) return;
    const s = stateRef.current;
    s.clickRippleRadius = 10;
    s.clickRippleAlpha = 1;

    // React with playful micro-behavior
    s.isBlinking = true;
    s.blinkProgress = 0.95;
    s.smileLevel = 1;
    s.eyebrowRaise = 0.6;
    setInternalMood("happy");

    const phrases = [
      "I am listening. What can I do for you?",
      "Neural pathways synchronized and ready.",
      "Greetings. How may I assist your workflow today?",
      "All systems operational. Ask me anything.",
    ];
    const picked = phrases[Math.floor(Math.random() * phrases.length)];
    setLastSpeechNotice(picked);
    if (onInteract) onInteract(picked);

    setTimeout(() => {
      setInternalMood("idle");
    }, 2800);
  };

  useEffect(() => {
    window.addEventListener("mousemove", handleMouseMove);
    return () => window.removeEventListener("mousemove", handleMouseMove);
  }, [handleMouseMove]);

  // Main 60fps holographic rendering loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animId: number;
    let audioDataArray: Uint8Array | null = null;
    if (audioAnalyser) {
      audioDataArray = new Uint8Array(audioAnalyser.frequencyBinCount) as unknown as Uint8Array;
    }

    const render = () => {
      animId = requestAnimationFrame(render);
      const width = canvas.width;
      const height = canvas.height;
      const cx = width / 2;
      const cy = height / 2;
      const now = Date.now();
      const s = stateRef.current;
      const colors = THEME_CONFIGS[theme];

      // Audio analysis
      let audioVolume = 0;
      if (audioAnalyser && audioDataArray) {
        audioAnalyser.getByteFrequencyData(audioDataArray as any);
        let sum = 0;
        for (let i = 0; i < audioDataArray.length; i++) sum += audioDataArray[i];
        audioVolume = sum / (audioDataArray.length * 255);
        setAudioFeedbackLevel(audioVolume);
      } else if (isSpeaking) {
        // Synthesize natural speech phoneme oscillation
        audioVolume = Math.sin(now * 0.015) * 0.35 + Math.sin(now * 0.038) * 0.25 + 0.3;
      } else if (isListening) {
        audioVolume = Math.sin(now * 0.008) * 0.15 + 0.1;
      }

      // 1. Biological Kinematics Update
      // Blinking
      if (!s.isBlinking && now > s.nextBlinkTime) {
        s.isBlinking = true;
        s.blinkSpeed = 0.15;
        // Schedule next blink (natural Poisson 2.5 - 5.5s)
        const isDouble = Math.random() < 0.22;
        s.nextBlinkTime = now + (isDouble ? 400 : 2500 + Math.random() * 3200);
        if (isDouble && !s.doubleBlinkPending) {
          s.doubleBlinkPending = true;
        } else {
          s.doubleBlinkPending = false;
        }
      }

      if (s.isBlinking) {
        s.blinkProgress += s.blinkSpeed;
        if (s.blinkProgress >= 1) {
          s.blinkProgress = 1;
          s.blinkSpeed = -0.11; // Open slightly smoother than shut
        } else if (s.blinkProgress <= 0) {
          s.blinkProgress = 0;
          s.isBlinking = false;
        }
      }

      // Saccadic Micro-Movements
      if (now > s.nextSaccadeTime) {
        s.saccadeJitterX = (Math.random() - 0.5) * 0.08;
        s.saccadeJitterY = (Math.random() - 0.5) * 0.06;
        s.nextSaccadeTime = now + 800 + Math.random() * 2200;
      }

      // Gaze damping (smooth human eye pursuit)
      const targetX = s.targetGazeX + s.saccadeJitterX;
      const targetY = s.targetGazeY + s.saccadeJitterY;
      s.currentGazeX += (targetX - s.currentGazeX) * 0.08;
      s.currentGazeY += (targetY - s.currentGazeY) * 0.08;
      s.headYaw = s.currentGazeX * 0.35; // Head turns slightly toward gaze
      s.headPitch = s.currentGazeY * 0.25;

      // Breathing rhythm
      s.breathPhase += 0.035;
      const breathOffset = Math.sin(s.breathPhase) * 2.5;

      // Mood-specific targets
      let targetMouth = 0;
      let targetSmile = 0;
      let targetEyebrow = 0;
      let targetPupil = 0.65;

      if (activeMood === "speaking") {
        targetMouth = Math.max(0.15, Math.min(0.9, audioVolume * 1.6));
        targetSmile = 0.2;
        targetEyebrow = Math.sin(now * 0.005) * 0.2;
        targetPupil = 0.72;
      } else if (activeMood === "listening") {
        targetMouth = 0.05;
        targetSmile = 0.15;
        targetEyebrow = 0.25;
        targetPupil = 0.85; // Dilates during intent listening
      } else if (activeMood === "thinking") {
        targetMouth = 0.02;
        targetSmile = -0.1;
        targetEyebrow = -0.45; // Furrow brow
        targetPupil = 0.55;
        // Cognitive look-away
        s.currentGazeX += (-0.6 - s.currentGazeX) * 0.05;
        s.currentGazeY += (-0.5 - s.currentGazeY) * 0.05;
      } else if (activeMood === "happy") {
        targetMouth = 0.25;
        targetSmile = 0.95;
        targetEyebrow = 0.4;
        targetPupil = 0.75;
      } else if (activeMood === "surprised") {
        targetMouth = 0.6;
        targetSmile = 0;
        targetEyebrow = 0.85;
        targetPupil = 0.9;
      }

      s.mouthOpen += (targetMouth - s.mouthOpen) * 0.25;
      s.smileLevel += (targetSmile - s.smileLevel) * 0.1;
      s.eyebrowRaise += (targetEyebrow - s.eyebrowRaise) * 0.1;
      s.pupilDilation += (targetPupil - s.pupilDilation) * 0.08;

      s.haloAngle += 0.008 + audioVolume * 0.02;
      s.scanlineY = (s.scanlineY + 1.2) % height;
      s.pulse += 0.04;

      // 2. Render Frame
      ctx.clearRect(0, 0, width, height);

      // Deep Holographic Space Gradient
      const bgGrad = ctx.createRadialGradient(cx, cy, 10, cx, cy, width * 0.65);
      bgGrad.addColorStop(0, colors.bgGlow);
      bgGrad.addColorStop(1, "transparent");
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // Rotating Sci-Fi Gyroscopic Ring / Halo
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(s.haloAngle);
      ctx.strokeStyle = colors.halo;
      ctx.lineWidth = 1;
      ctx.setLineDash([8, 12, 2, 12]);
      ctx.beginPath();
      const ringRadius = Math.min(width, height) * 0.42;
      ctx.arc(0, 0, ringRadius, 0, Math.PI * 2);
      ctx.stroke();

      // Tick markers around halo
      ctx.setLineDash([]);
      for (let i = 0; i < 16; i++) {
        const rad = (i / 16) * Math.PI * 2;
        const x1 = Math.cos(rad) * (ringRadius - 4);
        const y1 = Math.sin(rad) * (ringRadius - 4);
        const x2 = Math.cos(rad) * (ringRadius + 4);
        const y2 = Math.sin(rad) * (ringRadius + 4);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
      ctx.restore();

      // Audio reactive wave ripples around head
      if (audioVolume > 0.05) {
        ctx.save();
        ctx.strokeStyle = colors.primary;
        ctx.lineWidth = 1.5;
        ctx.globalAlpha = Math.min(0.6, audioVolume);
        const rippleR = ringRadius * (0.8 + audioVolume * 0.4);
        ctx.beginPath();
        ctx.arc(cx, cy, rippleR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Particles
      ctx.save();
      for (const p of s.particles) {
        p.x += p.vx;
        p.y += p.vy;
        if (p.x < -140 || p.x > 140) p.vx *= -1;
        if (p.y < -170 || p.y > 170) p.vy *= -1;
        ctx.fillStyle = colors.accent;
        ctx.globalAlpha = p.alpha * 0.7;
        ctx.beginPath();
        ctx.arc(cx + p.x, cy + p.y + breathOffset, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // 3. 3D Neural Wireframe Facial Architecture
      ctx.save();
      const faceScale = Math.min(width, height) / 360;
      ctx.translate(cx + s.headYaw * 15, cy + breathOffset + s.headPitch * 10);
      ctx.scale(faceScale, faceScale);

      ctx.strokeStyle = colors.primary;
      ctx.fillStyle = colors.secondary;
      ctx.lineWidth = 1.2;
      ctx.shadowColor = colors.primary;
      ctx.shadowBlur = 10;

      // Head Outline & Cranial Silhouette
      ctx.beginPath();
      ctx.ellipse(0, -10, 68, 92, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Cheekbones & Temple Contours
      ctx.beginPath();
      ctx.moveTo(-60, -20);
      ctx.quadraticCurveTo(-72, 20, -42, 65);
      ctx.quadraticCurveTo(0, 95, 42, 65);
      ctx.quadraticCurveTo(72, 20, 60, -20);
      ctx.stroke();

      // Forehead Neural Nodes & Crown Mesh
      ctx.beginPath();
      ctx.moveTo(-45, -55);
      ctx.lineTo(0, -75);
      ctx.lineTo(45, -55);
      ctx.lineTo(25, -35);
      ctx.lineTo(0, -45);
      ctx.lineTo(-25, -35);
      ctx.closePath();
      ctx.stroke();

      // Eyebrows
      const browOffset = s.eyebrowRaise * 8;
      // Left Brow
      ctx.beginPath();
      ctx.moveTo(-52, -32 - browOffset);
      ctx.quadraticCurveTo(-32, -38 - browOffset, -14, -28 - browOffset);
      ctx.lineWidth = 2.4;
      ctx.stroke();

      // Right Brow
      ctx.beginPath();
      ctx.moveTo(14, -28 - browOffset);
      ctx.quadraticCurveTo(32, -38 - browOffset, 52, -32 - browOffset);
      ctx.stroke();
      ctx.lineWidth = 1.2;

      // 4. Ocular Cybernetic Eyes with Realistic Blinking & Saccades
      const eyeSpacing = 32;
      const eyeY = -12;
      const eyeWidth = 24;
      const eyeHeight = 15 * (1 - s.blinkProgress); // Blinking squishes height to 0

      [-1, 1].forEach((side) => {
        const eyeCenterX = side * eyeSpacing;
        const gazeShiftX = s.currentGazeX * 6;
        const gazeShiftY = s.currentGazeY * 5;

        // Eye Sockets
        ctx.beginPath();
        ctx.ellipse(eyeCenterX, eyeY, eyeWidth * 0.9, 13, 0, 0, Math.PI * 2);
        ctx.strokeStyle = colors.halo;
        ctx.stroke();

        if (s.blinkProgress < 0.92) {
          // Open Eyelids Arc
          ctx.beginPath();
          ctx.ellipse(eyeCenterX, eyeY, eyeWidth, Math.max(1, eyeHeight), 0, 0, Math.PI * 2);
          ctx.strokeStyle = colors.primary;
          ctx.stroke();

          // Iris (Cybernetic concentric rings)
          const irisX = eyeCenterX + gazeShiftX;
          const irisY = eyeY + gazeShiftY;
          const irisRadius = Math.min(8.5, Math.max(2, eyeHeight * 0.6));

          ctx.beginPath();
          ctx.arc(irisX, irisY, irisRadius, 0, Math.PI * 2);
          ctx.fillStyle = colors.glow;
          ctx.fill();
          ctx.strokeStyle = colors.primary;
          ctx.stroke();

          // Pupil with Dilation
          const pupilRadius = irisRadius * s.pupilDilation * 0.75;
          ctx.beginPath();
          ctx.arc(irisX, irisY, pupilRadius, 0, Math.PI * 2);
          ctx.fillStyle = "#0c0d14";
          ctx.fill();

          // Cornea Light Glint (Vital human cue)
          ctx.beginPath();
          ctx.arc(irisX - 2.5, irisY - 2.5, 1.8, 0, Math.PI * 2);
          ctx.fillStyle = "#ffffff";
          ctx.fill();
        } else {
          // Fully closed eyelid line
          ctx.beginPath();
          ctx.moveTo(eyeCenterX - eyeWidth, eyeY);
          ctx.quadraticCurveTo(eyeCenterX, eyeY + 2, eyeCenterX + eyeWidth, eyeY);
          ctx.strokeStyle = colors.primary;
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.lineWidth = 1.2;
        }
      });

      // 5. Nose Bridge and Tip
      ctx.beginPath();
      ctx.moveTo(0, -18);
      ctx.lineTo(s.headYaw * 3, 14);
      ctx.lineTo(sideSign(s.headYaw) * 6, 20);
      ctx.lineTo(-6, 20);
      ctx.lineTo(6, 20);
      ctx.strokeStyle = colors.secondary;
      ctx.stroke();

      // 6. Mouth & Dynamic Lip-Sync
      const mouthY = 48;
      const mouthOpenAmount = s.mouthOpen * 20;
      const smileLift = s.smileLevel * 7;

      ctx.beginPath();
      // Upper lip
      ctx.moveTo(-24, mouthY - smileLift);
      ctx.quadraticCurveTo(-10, mouthY - smileLift - 3, 0, mouthY - smileLift - 1);
      ctx.quadraticCurveTo(10, mouthY - smileLift - 3, 24, mouthY - smileLift);

      if (s.mouthOpen > 0.05) {
        // Lower lip curves down
        ctx.quadraticCurveTo(12, mouthY - smileLift + mouthOpenAmount, 0, mouthY - smileLift + mouthOpenAmount);
        ctx.quadraticCurveTo(-12, mouthY - smileLift + mouthOpenAmount, -24, mouthY - smileLift);
        ctx.closePath();
        ctx.fillStyle = "rgba(12, 13, 20, 0.85)";
        ctx.fill();

        // Inner glowing viseme wave
        ctx.beginPath();
        ctx.moveTo(-16, mouthY - smileLift + mouthOpenAmount * 0.45);
        ctx.lineTo(16, mouthY - smileLift + mouthOpenAmount * 0.45);
        ctx.strokeStyle = colors.accent;
        ctx.lineWidth = 1.8;
        ctx.stroke();
        ctx.lineWidth = 1.2;
      } else {
        // Closed smiling or neutral mouth
        ctx.quadraticCurveTo(0, mouthY - smileLift + 4, 24, mouthY - smileLift);
        ctx.strokeStyle = colors.primary;
        ctx.lineWidth = 1.8;
        ctx.stroke();
        ctx.lineWidth = 1.2;
      }

      // Chin Contour
      ctx.beginPath();
      ctx.arc(0, 72, 16, 0.2, Math.PI - 0.2);
      ctx.strokeStyle = colors.halo;
      ctx.stroke();

      ctx.restore();

      // 7. Click ripple wave
      if (s.clickRippleAlpha > 0.01) {
        ctx.save();
        ctx.strokeStyle = colors.primary;
        ctx.lineWidth = 2;
        ctx.globalAlpha = s.clickRippleAlpha;
        ctx.beginPath();
        ctx.arc(cx, cy, s.clickRippleRadius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
        s.clickRippleRadius += 5;
        s.clickRippleAlpha *= 0.92;
      }

      // 8. Horizontal Scanline Sweep
      ctx.save();
      ctx.strokeStyle = colors.glow;
      ctx.globalAlpha = 0.25;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, s.scanlineY);
      ctx.lineTo(width, s.scanlineY);
      ctx.stroke();
      ctx.restore();
    };

    render();
    return () => cancelAnimationFrame(animId);
  }, [theme, activeMood, isSpeaking, isListening, audioAnalyser]);

  function sideSign(n: number): number {
    return n >= 0 ? 1 : -1;
  }

  // Size configurations
  const dimensions =
    size === "sm"
      ? "w-44 h-44"
      : size === "lg"
      ? "w-80 h-80"
      : size === "chamber" || isFullscreen
      ? "w-full h-full min-h-[460px]"
      : "w-64 h-64";

  return (
    <div
      ref={containerRef}
      className={`relative select-none flex flex-col items-center justify-center rounded-2xl bg-[#090b11] border border-cyan-500/30 overflow-hidden shadow-2xl transition-all ${dimensions} ${className} ${
        isFullscreen ? "fixed inset-0 z-50 rounded-none border-0" : ""
      }`}
    >
      {/* Background Matrix & Grid lines */}
      <div
        className="absolute inset-0 pointer-events-none opacity-20"
        style={{
          backgroundImage: `radial-gradient(circle at 50% 50%, ${THEME_CONFIGS[theme].primary} 1px, transparent 1px)`,
          backgroundSize: "24px 24px",
        }}
      />

      {/* Hologram Header HUD */}
      <div className="absolute top-3 left-3 right-3 flex items-center justify-between text-[11px] font-mono z-10 pointer-events-auto">
        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/60 border border-white/10 backdrop-blur-md">
          <span
            className="h-2 w-2 rounded-full animate-ping"
            style={{ backgroundColor: THEME_CONFIGS[theme].primary }}
          />
          <span className="font-semibold tracking-wider text-white truncate max-w-[140px] sm:max-w-xs">{title}</span>
        </div>

        <div className="flex items-center gap-1">
          {/* View mode toggle */}
          <button
            type="button"
            onClick={() => setViewMode(viewMode === "photorealistic" ? "wireframe" : "photorealistic")}
            title={`Switch to ${viewMode === "photorealistic" ? "3D Wireframe" : "Photorealistic Hologram"} Mode`}
            className="px-2 py-1 rounded-lg bg-cyan-500/20 border border-cyan-500/40 text-cyan-300 hover:bg-cyan-500/30 text-[10px] font-semibold transition-colors"
          >
            {viewMode === "photorealistic" ? "Hologram View" : "Wireframe 3D"}
          </button>

          {/* Theme switcher */}
          <button
            type="button"
            onClick={() => {
              const keys: HologramTheme[] = ["cyan", "amber", "violet", "emerald"];
              const next = keys[(keys.indexOf(theme) + 1) % keys.length];
              setTheme(next);
            }}
            title={`Switch Theme (Current: ${THEME_CONFIGS[theme].label})`}
            className="p-1.5 rounded-lg bg-black/60 border border-white/10 text-neutral-300 hover:text-white transition-colors"
          >
            <Sparkles className="h-3.5 w-3.5" />
          </button>

          {/* Fullscreen chamber toggle */}
          <button
            type="button"
            onClick={() => setIsFullscreen(!isFullscreen)}
            title={isFullscreen ? "Exit Fullscreen" : "Chamber Mode"}
            className="p-1.5 rounded-lg bg-black/60 border border-white/10 text-neutral-300 hover:text-white transition-colors"
          >
            {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              title="Close Hologram"
              className="p-1.5 rounded-lg bg-black/60 border border-white/10 text-neutral-300 hover:text-red-400 transition-colors"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Main Content Area: Photorealistic Image with Holographic UI Overlays or Canvas */}
      {viewMode === "photorealistic" ? (
        <div className="relative w-full h-full flex items-center justify-center overflow-hidden bg-black/90">
          <img
            src="/assets/aistudio/file_00000000dda48246bcaf8a0edaa85110_c5271ae7.png"
            alt="ULTIMATE AI Hologram Assistant"
            className="w-full h-full object-cover opacity-95 filter contrast-110 saturate-125"
          />
          {/* Cybernetic Scanlines */}
          <div className="absolute inset-0 pointer-events-none bg-[linear-gradient(rgba(0,240,255,0.03)_1px,transparent_1px)] bg-[size:100%_4px]" />
          {/* Glowing Floor Projector Base Effect */}
          <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-3/4 h-16 bg-gradient-to-t from-cyan-500/40 via-cyan-400/20 to-transparent blur-xl pointer-events-none" />
          <div className="absolute bottom-2 left-1/2 -translate-x-1/2 w-1/2 h-4 rounded-full bg-cyan-400/80 shadow-[0_0_30px_rgba(0,240,255,0.9)] pointer-events-none" />

          {/* Interactive Speech Bubble overlay */}
          <div className="absolute top-16 right-6 max-w-[200px] bg-cyan-950/80 border border-cyan-400/50 rounded-2xl p-3 shadow-[0_0_20px_rgba(0,240,255,0.3)] backdrop-blur-md animate-pulse">
            <p className="text-[11px] font-mono text-cyan-200">Hello! How can I help you today?</p>
          </div>
        </div>
      ) : (
        <canvas
          ref={canvasRef}
          width={isFullscreen ? 800 : size === "lg" ? 480 : 380}
          height={isFullscreen ? 800 : size === "lg" ? 480 : 380}
          onClick={handleFaceClick}
          className="w-full h-full cursor-pointer touch-none"
          title="Tap or click to interact with the holographic face"
        />
      )}

      {/* Hologram Bottom Telemetry HUD */}
      {showHud && (
        <div className="absolute bottom-3 left-3 right-3 flex flex-col sm:flex-row items-center justify-between gap-2 text-[10px] font-mono z-10 pointer-events-auto">
          {/* Status Badge */}
          <div className="flex items-center gap-2 px-2.5 py-1 rounded-full bg-black/70 border border-white/10 backdrop-blur-md">
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: THEME_CONFIGS[theme].primary }}
            />
            <span className="text-neutral-300 uppercase tracking-wider">
              MODE: <strong className="text-white">{activeMood}</strong>
            </span>
            <span className="text-neutral-500">|</span>
            <span className="text-neutral-400">
              AUDIO: <strong className="text-white">{Math.round(audioFeedbackLevel * 100)}%</strong>
            </span>
          </div>

          {/* Quick Mood Manual Trigger Buttons */}
          <div className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/70 border border-white/10 backdrop-blur-md">
            <button
              type="button"
              onClick={() => setInternalMood("idle")}
              title="Neutral Rest"
              className={`px-1.5 py-0.5 rounded text-[10px] transition-colors ${
                activeMood === "idle" ? "bg-amber-500/30 text-amber-300" : "text-neutral-400 hover:text-white"
              }`}
            >
              Rest
            </button>
            <button
              type="button"
              onClick={() => setInternalMood("listening")}
              title="Listening Gaze"
              className={`px-1.5 py-0.5 rounded text-[10px] transition-colors ${
                activeMood === "listening" ? "bg-amber-500/30 text-amber-300" : "text-neutral-400 hover:text-white"
              }`}
            >
              Listen
            </button>
            <button
              type="button"
              onClick={() => setInternalMood("thinking")}
              title="Deep Synaptic Analysis"
              className={`px-1.5 py-0.5 rounded text-[10px] transition-colors ${
                activeMood === "thinking" ? "bg-amber-500/30 text-amber-300" : "text-neutral-400 hover:text-white"
              }`}
            >
              Think
            </button>
            <button
              type="button"
              onClick={() => setInternalMood("speaking")}
              title="Synthesizing Speech"
              className={`px-1.5 py-0.5 rounded text-[10px] transition-colors ${
                activeMood === "speaking" ? "bg-amber-500/30 text-amber-300" : "text-neutral-400 hover:text-white"
              }`}
            >
              Speak
            </button>
            <button
              type="button"
              onClick={() => setInternalMood("happy")}
              title="Human Smile"
              className={`px-1.5 py-0.5 rounded text-[10px] transition-colors ${
                activeMood === "happy" ? "bg-amber-500/30 text-amber-300" : "text-neutral-400 hover:text-white"
              }`}
            >
              Smile
            </button>
          </div>
        </div>
      )}

      {/* Interactive Speech Banner if clicked */}
      {lastSpeechNotice && isFullscreen && (
        <div className="absolute bottom-14 px-6 py-2 rounded-xl bg-black/80 border border-white/15 backdrop-blur-lg text-xs font-mono text-center text-white/90 shadow-xl max-w-lg">
          &ldquo;{lastSpeechNotice}&rdquo;
        </div>
      )}
    </div>
  );
};
