// The overview map: the whole document drawn as thin strokes beside the text, with the visible part marked. Clicking or
// dragging in it scrolls there.
import type { EditorView } from "@codemirror/view";
import { useEffect, useRef } from "react";

const WIDTH = 100;
const ROW = 3;

export function Minimap({ view, version }: { view: EditorView; /** Changes with the document. */ version: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const slider = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const scroller = view.scrollDOM;
    const place = () => {
      const map = canvas.current;
      if (!map || !slider.current) return;
      const room = map.parentElement!.clientHeight;
      const drawn = Math.min(view.state.doc.lines * ROW, map.height / devicePixelRatio);
      const scale = drawn / Math.max(scroller.scrollHeight, 1);
      const top = scroller.scrollTop * scale;
      const height = Math.min(scroller.clientHeight * scale, drawn);
      // A map taller than the window scrolls along with the text.
      const hidden = Math.max(0, drawn - room);
      const progress = scroller.scrollTop / Math.max(1, scroller.scrollHeight - scroller.clientHeight);
      const offset = hidden * progress;
      map.style.transform = `translateY(${-offset}px)`;
      Object.assign(slider.current.style, { top: `${top - offset}px`, height: `${Math.max(height, 12)}px` });
    };
    const draw = () => {
      const map = canvas.current;
      const context = map?.getContext("2d");
      if (!map || !context) return;
      const { doc } = view.state;
      // Canvases have a size limit; the end of an enormous document is left out.
      const rows = Math.min(doc.lines, 5000);
      map.width = WIDTH * devicePixelRatio;
      map.height = rows * ROW * devicePixelRatio;
      Object.assign(map.style, { width: `${WIDTH}px`, height: `${rows * ROW}px` });
      context.scale(devicePixelRatio, devicePixelRatio);
      context.fillStyle = getComputedStyle(view.dom).color;
      context.globalAlpha = 0.45;
      let row = 0;
      for (const line of doc.iterLines(1, rows + 1)) {
        for (const word of line.slice(0, WIDTH).matchAll(/\S+/g))
          context.fillRect(word.index + 2, row * ROW, word[0].length, ROW - 1);
        row++;
      }
      place();
    };
    const frame = requestAnimationFrame(draw);
    scroller.addEventListener("scroll", place, { passive: true });
    const observer = new ResizeObserver(place);
    observer.observe(scroller);
    return () => {
      cancelAnimationFrame(frame);
      scroller.removeEventListener("scroll", place);
      observer.disconnect();
    };
  }, [view, version]);

  const scrollTo = (e: React.PointerEvent<HTMLDivElement>) => {
    const map = canvas.current!;
    const at = (e.clientY - map.getBoundingClientRect().top) / Math.max(1, map.offsetHeight);
    view.scrollDOM.scrollTop = at * view.scrollDOM.scrollHeight - view.scrollDOM.clientHeight / 2;
  };
  return (
    <div
      aria-label="Overview Map"
      className="relative shrink-0 cursor-default touch-none overflow-hidden border-l border-line bg-view"
      style={{ width: WIDTH }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        scrollTo(e);
      }}
      onPointerMove={(e) => e.buttons === 1 && scrollTo(e)}
      onWheel={(e) => void (view.scrollDOM.scrollTop += e.deltaY)}
    >
      <canvas ref={canvas} className="absolute left-0 top-0" />
      <div ref={slider} className="absolute inset-x-0 bg-accent/20" />
    </div>
  );
}
