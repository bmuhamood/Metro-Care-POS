import React, { useState, useEffect } from 'react';

interface QuantityInputProps {
  value: number;
  onChange: (value: number) => void;
  max?: number;
  min?: number;
  step?: number;
  className?: string;
  placeholder?: string;
}

/**
 * QuantityInput - allows free-form typing including intermediate states like "." and "1.".
 * Uses text+decimal inputMode so mobile/web keypads allow decimals reliably.
 */
export const QuantityInput: React.FC<QuantityInputProps> = ({
  value,
  onChange,
  max,
  min = 0,
  className = '',
  placeholder = '0',
}) => {
  const [localValue, setLocalValue] = useState<string>(String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setLocalValue(String(value));
  }, [value, focused]);

  const normalize = (raw: string) => {
    let v = raw.replace(',', '.').trim();
    if (v.startsWith('.')) v = '0' + v;
    if (v.startsWith('-.')) v = '-0' + v.slice(1);
    return v;
  };

  const commit = (raw: string) => {
    // Don't commit intermediate decimal states (e.g. "1.", "0.") so users can type 1.5/0.5.
    if (raw === '' || raw === '-' || raw === '.' || raw.endsWith('.')) return;
    const v = normalize(raw);
    if (v === '' || v === '-' || v === '-0.') return;
    const parsed = Number(v);
    if (!Number.isFinite(parsed)) return;
    if (parsed < min) return;
    if (max !== undefined && parsed > max) return;
    onChange(parseFloat(parsed.toFixed(4)));
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value.replace(',', '.');
    // allow only valid decimal typing (including ".", "0.", ".5")
    if (raw !== '' && !/^-?\d*\.?\d*$/.test(raw)) return;
    setLocalValue(raw);
    commit(raw);
  };

  const handleBlur = () => {
    setFocused(false);
    const raw = localValue.replace(',', '.');
    const v = normalize(raw);
    if (v === '' || v === '.' || v === '-' || v.endsWith('.') || !Number.isFinite(Number(v))) {
      // If user left an intermediate value, normalize it if possible; otherwise restore.
      if (v.endsWith('.') && Number.isFinite(Number(v.slice(0, -1)))) {
        const parsed = parseFloat(v.slice(0, -1));
        const rounded = parseFloat(Math.min(max ?? parsed, Math.max(min, parsed)).toFixed(4));
        setLocalValue(String(rounded));
        onChange(rounded);
        return;
      }
      setLocalValue(String(value));
      return;
    }
    let parsed = parseFloat(v);
    if (max !== undefined && parsed > max) parsed = max;
    if (parsed < min) parsed = min;
    const rounded = parseFloat(parsed.toFixed(4));
    setLocalValue(String(rounded));
    onChange(rounded);
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      value={localValue}
      onFocus={() => setFocused(true)}
      onChange={handleChange}
      onBlur={handleBlur}
      className={className}
      placeholder={placeholder}
      title="Supports decimals (e.g. 0.5, 1.25)"
    />
  );
};
