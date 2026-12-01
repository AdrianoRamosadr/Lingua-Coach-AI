import { useEffect, useRef } from 'react';

interface AudioWaveformProps {
  analyser: AnalyserNode | null;
  isListening: boolean;
  isCoachSpeaking: boolean;
}

export function AudioWaveform({
  analyser,
  isListening,
  isCoachSpeaking,
}: AudioWaveformProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    const dataArray = analyser ? new Uint8Array(analyser.frequencyBinCount) : null;
    let phase = 0;

    const render = () => {
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        if (canvas.width !== Math.round(rect.width * dpr) || canvas.height !== Math.round(rect.height * dpr)) {
          canvas.width = Math.round(rect.width * dpr);
          canvas.height = Math.round(rect.height * dpr);
        }
      }

      const width = canvas.width;
      const height = canvas.height;
      ctx.clearRect(0, 0, width, height);

      const barCount = 44;
      const gap = width / barCount;
      const barWidth = Math.max(2 * dpr, gap * 0.45);
      const centerY = height / 2;

      if (analyser && dataArray && isListening && !isCoachSpeaking) {
        analyser.getByteFrequencyData(dataArray);
      }

      phase += isCoachSpeaking ? 0.14 : isListening ? 0.08 : 0.03;

      const isDark = document.documentElement.classList.contains('dark');
      const activeColor = isCoachSpeaking
        ? isDark
          ? '#38BDF8'
          : '#0284C7'
        : isListening
          ? isDark
            ? '#60A5FA'
            : '#1D4ED8'
          : isDark
            ? '#334155'
            : '#CBD5E1';

      ctx.fillStyle = activeColor;

      for (let i = 0; i < barCount; i++) {
        let ratio = 0.08;
        if (isCoachSpeaking) {
          ratio =
            0.22 +
            0.55 *
              Math.abs(Math.sin(phase + i * 0.35)) *
              Math.abs(Math.cos(phase * 0.6 + i * 0.15));
        } else if (isListening && dataArray) {
          const binIndex = Math.min(
            dataArray.length - 1,
            Math.floor((i / barCount) * (dataArray.length * 0.55))
          );
          const raw = dataArray[binIndex] / 255;
          ratio = Math.max(0.1, raw * 0.92 + 0.05 * Math.sin(phase + i * 0.4));
        } else {
          ratio = 0.08 + 0.03 * Math.sin(phase + i * 0.25);
        }

        const barHeight = Math.max(4 * dpr, ratio * (height * 0.82));
        const x = i * gap + (gap - barWidth) / 2;
        const y = centerY - barHeight / 2;

        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barHeight, barWidth / 2);
        ctx.fill();
      }

      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(animId);
  }, [analyser, isListening, isCoachSpeaking]);

  return (
    <canvas
      ref={canvasRef}
      className="h-14 w-full"
      aria-label="Visualizador de áudio em tempo real"
    />
  );
}
