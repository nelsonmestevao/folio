type SwitchProps = {
  name: string;
  /** What it does, for a screen reader, when the name doesn't say all */
  label?: string;
  on: boolean;
  onTurn: (on: boolean) => void;
};

export function Switch({ name, label = name, on, onTurn }: SwitchProps) {
  return (
    <div className="line">
      <span>{name}</span>
      <button
        type="button"
        className="switch"
        role="switch"
        aria-checked={on}
        aria-label={label}
        onClick={() => onTurn(!on)}
      />
    </div>
  );
}
