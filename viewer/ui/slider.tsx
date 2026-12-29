// The seam's slider (docs/skins.md): a number along a short scale, by a drag or the keys (the arrows a step, Page Up
// and Page Down, Home and End), its value written beside it with its unit, on UI SDK's Slider. The value is the page's:
// it hears each step as it moves (a drag shows its effect live) and keeps it. Its name and its unit are said to a screen
// reader with the value ("4 px"). Its props are this project's own, so another library can stand behind it and no page
// changes.
//
// Parts: the whole (`slider`), its `slider-value`, `slider-control`, `slider-track`,
// `slider-indicator` (the filled part) and `slider-thumb`; the library marks the whole `data-dragging` while a thumb is
// dragged.

import { Slider as UiSlider, SliderControl, SliderIndicator, SliderThumb, SliderTrack, SliderValue } from "@ui-sdk/react/slider";
import type { ReactNode } from "react";

import "./slider.css";

interface Props {
  /** Names it for a screen reader ("Event spacing"). */
  label: string;
  value: number;
  min: number;
  max: number;
  /** How far one step moves: 1 unless said. */
  step?: number;
  /** Written after the value, and said with it ("px"). */
  unit: string;
  /** Each step as it moves (every step of a drag, every key): the page keeps it. */
  onChange: (value: number) => void;
}

/** A number along a short scale, its value written beside it. */
export function Slider({ label, value, min, max, step = 1, unit, onChange }: Props): ReactNode {
  const said = (number: number) => `${number} ${unit}`;
  return (
    <UiSlider data-part="slider" value={value} min={min} max={max} step={step} format={said} onValueChange={(next) => onChange(next)}>
      <SliderControl data-part="slider-control">
        <SliderTrack data-part="slider-track">
          <SliderIndicator data-part="slider-indicator" />
          <SliderThumb data-part="slider-thumb" aria-label={label} />
        </SliderTrack>
      </SliderControl>
      <SliderValue data-part="slider-value">{said(value)}</SliderValue>
    </UiSlider>
  );
}
