import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
} from "react";

type SliderProps = {
  name: string;
  min: number;
  max: number;
  step: number;
  value: number;
  /** What stands at its two ends */
  from?: ReactNode;
  to?: ReactNode;
  /** wedge: the track is itself what it sets */
  look?: "wedge";
  /** The colours of its track */
  track?: string;
  /** Where the value lies that it came with */
  own?: number;
  disabled?: boolean;
  /** At once, while it moves */
  onSlide: (value: number) => void;
  /** It was let go, a key moved it, or it went away while it was held */
  onDone?: () => void;
};

export function Slider(props: SliderProps) {
  const { name, min, max, step, value, from, to, look, track, own, disabled, onSlide } = props;
  const field = useRef<HTMLInputElement>(null);
  const share = (v: number) => ((v - min) / (max - min || 1)).toFixed(4);

  // (React calls `onChange` while it moves. That it was let go only the browser's own event says.)
  const held = useRef(false);
  const done = useEffectEvent(() => {
    held.current = false;
    props.onDone?.();
  });
  useEffect(() => {
    const el = field.current;
    const tell = () => done();
    el?.addEventListener("change", tell);
    return () => el?.removeEventListener("change", tell);
  }, []);
  useLayoutEffect(
    () => () => {
      if (held.current) done();
    },
    [],
  );

  function slide(to: number) {
    held.current = true;
    onSlide(to);
  }

  return (
    <div className="sl">
      {from}
      <span className={look ? `tk ${look}` : "tk"}>
        <input
          ref={field}
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          aria-label={name}
          title={name}
          style={{ "--v": share(value), ...(track ? { "--tr": track } : {}) } as CSSProperties}
          onChange={(event) => slide(+event.target.value)}
        />
        {own === undefined ? null : (
          <i style={{ left: `calc(13px + (100% - 26px) * ${share(own)})` }} />
        )}
      </span>
      {to}
    </div>
  );
}
