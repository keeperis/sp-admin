'use client';
import { NumberInput, Select, TextInput } from '@mantine/core';
import type { ShopDpdLocker } from '@/lib/shop/commerce-contract';
import type { DpdRecipient } from '@/lib/shop/dpd-recipient';

type RecipientFieldsProps = {
  recipient: DpdRecipient;
  changeRecipient: (key: keyof DpdRecipient, value: string) => void;
  disabled: boolean;
};

export function DpdContactFields({
  recipient,
  changeRecipient,
  disabled,
  orderEmail = false,
}: RecipientFieldsProps & { orderEmail?: boolean }) {
  return (
    <>
      <TextInput
        label="Gavėjo vardas ir pavardė"
        value={recipient.name}
        onChange={(event) => changeRecipient('name', event.currentTarget.value)}
        error={
          recipient.name.length > 35
            ? 'DPD gavėjo vardui ir pavardei priima iki 35 simbolių. Pakoreguok tik siuntos gavėjo įrašą.'
            : undefined
        }
        required
        maxLength={35}
        disabled={disabled}
      />
      <TextInput
        label="Gavėjo telefonas"
        description="Naudok tarptautinį formatą, pvz., +370…"
        type="tel"
        value={recipient.phone}
        onChange={(event) => changeRecipient('phone', event.currentTarget.value)}
        required
        pattern="[+][1-9][0-9]{7,14}"
        maxLength={16}
        disabled={disabled}
      />
      <TextInput
        label="Gavėjo el. paštas"
        type="email"
        value={recipient.email}
        onChange={(event) => changeRecipient('email', event.currentTarget.value)}
        description={
          orderEmail
            ? 'El. paštas neprivalomas. Įrašyk jį, jei nori gavėjui siųsti pranešimus apie užsakymą.'
            : 'El. paštas neprivalomas. DPD pristatymo pranešimams naudoja telefono numerį.'
        }
        error={
          !orderEmail && recipient.email.length > 30
            ? 'DPD priima iki 30 simbolių. Gali išvalyti šį lauką — užsakymo el. paštas nesikeis.'
            : undefined
        }
        maxLength={orderEmail ? 254 : 30}
        disabled={disabled}
      />
    </>
  );
}

export function DpdDeliverySelect({
  deliveryType,
  changeDeliveryType,
  disabled,
}: {
  deliveryType: 'courier' | 'locker';
  changeDeliveryType: (type: 'courier' | 'locker') => void;
  disabled: boolean;
}) {
  return (
    <Select
      label="DPD pristatymo būdas"
      value={deliveryType}
      onChange={(value) => changeDeliveryType(value === 'courier' ? 'courier' : 'locker')}
      data={[
        { value: 'locker', label: 'Į DPD paštomatą' },
        { value: 'courier', label: 'Kurjeriu gavėjo adresu' },
      ]}
      allowDeselect={false}
      disabled={disabled}
    />
  );
}

export function DpdCourierAddressFields({
  recipient,
  changeRecipient,
  disabled,
}: RecipientFieldsProps) {
  return (
    <>
      <TextInput
        label="Gatvė, namo ir buto numeris"
        value={recipient.street}
        onChange={(event) => changeRecipient('street', event.currentTarget.value)}
        required
        maxLength={35}
        disabled={disabled}
      />
      <TextInput
        label="Miestas"
        value={recipient.city}
        onChange={(event) => changeRecipient('city', event.currentTarget.value)}
        required
        maxLength={25}
        disabled={disabled}
      />
      <TextInput
        label="Pašto kodas"
        description="Lietuvos pašto kodas — 5 skaitmenys."
        value={recipient.postalCode}
        onChange={(event) => changeRecipient('postalCode', event.currentTarget.value)}
        required
        pattern="[0-9]{5}"
        maxLength={5}
        disabled={disabled}
      />
    </>
  );
}

export function DpdLockerSelect({
  lockers,
  lockerId,
  selectLocker,
  disabled,
}: {
  lockers: ShopDpdLocker[];
  lockerId: string;
  selectLocker: (id: string | null) => void;
  disabled: boolean;
}) {
  return (
    <Select
      label="DPD paštomatas"
      placeholder="Ieškok pagal miestą, adresą ar pavadinimą"
      data={lockers.map((locker) => ({
        value: locker.id,
        label: `${locker.city} · ${locker.name} · ${locker.street}`,
      }))}
      value={lockerId || null}
      onChange={selectLocker}
      searchable
      required
      nothingFoundMessage="Paštomatų nerasta"
      disabled={disabled}
    />
  );
}

export function DpdWeightInput({
  weightKg,
  setWeightKg,
  deliveryType,
  disabled,
}: {
  weightKg: number | string;
  setWeightKg: (value: number | string) => void;
  deliveryType: 'locker' | 'courier';
  disabled: boolean;
}) {
  return (
    <NumberInput
      label="Supakuotos siuntos svoris (kg)"
      description={`Sverk kartu su pakuote. ${deliveryType === 'locker' ? 'Paštomatui — iki 20 kg.' : 'Kurjeriui — iki 31,5 kg.'}`}
      value={weightKg}
      onChange={setWeightKg}
      min={0.001}
      max={deliveryType === 'locker' ? 20 : 31.5}
      decimalScale={3}
      decimalSeparator=","
      allowNegative={false}
      required
      disabled={disabled}
    />
  );
}
