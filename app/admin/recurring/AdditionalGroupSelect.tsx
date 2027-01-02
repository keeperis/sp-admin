import { Button, Select, Stack } from '@mantine/core';
import type { additionalGroupSelection } from '@/lib/recurring/enrollment-plans';

export function AdditionalGroupSelect({
  selection,
  disabled,
  onChange,
  onThirdChange,
}: {
  selection: ReturnType<typeof additionalGroupSelection>;
  disabled: boolean;
  onChange: (value: string | null) => void;
  onThirdChange: (value: string | null) => void;
}) {
  if (!selection) return null;
  const unavailable = !disabled && !selection.options.length;
  const showThird = selection.value && (selection.thirdOptions.length || selection.invalidThird);
  return (
    <Stack gap="sm">
      <Select
        required
        label="Antroji grupė"
        description={
          selection.thirdGroupId || selection.requiresThird
            ? undefined
            : `Pasirinkus dvi grupes, pirmoje rezervuojama ${selection.primary} užs., antroje – ${selection.additional} užs.`
        }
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
      {showThird ? (
        <Select
          label="Trečioji grupė"
          description={
            selection.thirdGroupId
              ? 'Rezervuosime 8 artimiausius užsiėmimus iš visų trijų grupių pagal datą ir laiką. Neatvykus užsiėmimas nebus nurašytas – jis bus perkeltas į artimiausią laisvą laiką šiose grupėse.'
              : selection.requiresThird
                ? 'Nuo pasirinktos datos dviejose grupėse neužtenka užsiėmimų. Pasirinkite trečiąją grupę arba kitą pradžios datą.'
                : 'Neprivaloma. Pasirinkus trečiąją grupę bus rezervuoti 8 artimiausi užsiėmimai pagal bendrą trijų grupių tvarkaraštį.'
          }
          placeholder="Pasirinkite trečiąją grupę"
          disabled={disabled || !selection.thirdOptions.length}
          data={selection.thirdOptions}
          required={selection.requiresThird}
          clearable={!selection.requiresThird}
          clearButtonProps={{ 'aria-label': 'Išvalyti trečiąją grupę' }}
          value={selection.thirdGroupId}
          onChange={onThirdChange}
          error={
            selection.invalidThird
              ? 'Anksčiau pasirinkta trečioji grupė šiai datai netinka.'
              : undefined
          }
        />
      ) : null}
      {selection.invalidThird && selection.value && !selection.requiresThird && (
        <Button size="xs" variant="subtle" disabled={disabled} onClick={() => onThirdChange(null)}>
          Tęsti su dviem grupėmis
        </Button>
      )}
    </Stack>
  );
}
