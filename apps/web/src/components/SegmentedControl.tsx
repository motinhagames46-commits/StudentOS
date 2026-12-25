import type { LucideIcon } from 'lucide-react';
import { useId } from 'react';

/** Grupo de opções lado a lado com rádios nativos: as setas e o leitor de ecrã funcionam sem código próprio. */
export function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { value: T; label: string; icon?: LucideIcon }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const name = useId();
  return (
    <fieldset className="inline-flex rounded-lg border border-stone-200 bg-white p-1">
      <legend className="sr-only">{label}</legend>
      {options.map(({ value: option, label: text, icon: Icon }) => (
        <label
          key={option}
          className="relative inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-sm font-medium text-stone-600 hover:bg-stone-50 has-checked:bg-stone-900 has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent"
        >
          <input
            type="radio"
            name={name}
            checked={value === option}
            onChange={() => onChange(option)}
            className="absolute inset-0 cursor-pointer opacity-0"
          />
          {Icon && <Icon aria-hidden="true" className="size-3.5" />}
          {text}
        </label>
      ))}
    </fieldset>
  );
}
