import { Select } from '@mantine/core';
import type { additionalGroupSelection } from '@/lib/recurring/enrollment-plans';

export function AdditionalGroupSelect({
  selection,
  disabled,
  onChange,
}: {
  selection: ReturnType<typeof additionalGroupSelection>;
  disabled: boolean;
  onChange: (value: string | null) => void;
}) {
  if (!selection) return null;
  const unavailable = !disabled && !selection.options.length;
  return (
    <Select
      required
      label="Antroji grupė"
      description={`Pirmoje grupėje – ${selection.primary} užs., antroje – ${selection.additional} užs. Abi grupės lankomos nuo pasirinktos pradžios datos.`}
      placeholder="Pasirinkite antrąją grupę"
      disabled={disabled || unavailable}
      error={
        unavailable
          ? 'Šiai pradžios datai nėra tinkamos antros grupės. Pakeiskite datą arba planą.'
          : undefined
      }
      data={selection.options}
      value={selection.value}
      onChange={onChange}
      allowDeselect={false}
    />
  );
}
