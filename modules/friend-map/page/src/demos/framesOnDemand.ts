// Animation frames only while there is something to draw: for a drawing
// that is a still picture most of the time (the Spider web's canvases,
// WebLayer.tsx), in place of a loop that draws every frame for ever. Whoever
// changes what is drawn asks for a frame (wake); the drawing says, each frame,
// whether anything in it is still moving, and gets another only if so. So a
// burst of motion runs at the screen's pace and ends by itself, and a picture
// nothing is happening to costs nothing at all. No React here.

/** Frames on demand: `wake` asks for one, `stop` drops any asked for. */
export interface Frames {
  wake(): void;
  stop(): void;
}

/**
 * Frames for `draw`, which draws at `now` (the frame's time, as requestAnimationFrame gives it) and answers whether
 * anything it drew is still moving. `wake` has it called at the next animation frame, once however often it is asked
 * before then; after each call it is called again at the frame after only if it answered yes. Nothing is asked for
 * while the page is hidden, where frames do not run: `wake` again when it shows.
 */
export function framesOnDemand(draw: (now: number) => boolean): Frames {
  // The frame asked for and not yet drawn; 0 for none (a frame's handle is never 0).
  let asked = 0;
  const frame = (now: number) => {
    asked = 0;
    if (draw(now)) wake();
  };
  const wake = () => {
    if (asked === 0 && !document.hidden) asked = requestAnimationFrame(frame);
  };
  return {
    wake,
    stop() {
      cancelAnimationFrame(asked);
      asked = 0;
    },
  };
}
