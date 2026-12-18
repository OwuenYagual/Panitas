export interface CreatePartyFormValue {
  name: string;
  currencyCode: string;
  startsAt: string;
  description: string;
}

export type CreatePartyErrors = Partial<Record<keyof CreatePartyFormValue, string>>;

export function validateCreateParty(value: CreatePartyFormValue): CreatePartyErrors {
  const errors: CreatePartyErrors = {};
  if (!value.name.trim()) errors.name = 'Escribe un nombre para la salida.';
  else if (value.name.trim().length > 80) errors.name = 'Usa un nombre de hasta 80 caracteres.';
  if (!/^[A-Z]{3}$/.test(value.currencyCode)) errors.currencyCode = 'Elige una moneda válida.';
  const timestamp = Date.parse(value.startsAt);
  if (!value.startsAt || Number.isNaN(timestamp))
    errors.startsAt = 'Indica una fecha y hora válidas.';
  if (value.description.length > 240)
    errors.description = 'Usa una descripción de hasta 240 caracteres.';
  return errors;
}

export function validateDisplayName(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return 'Escribe el nombre que verán los demás.';
  if (trimmed.length > 40) return 'Usa un nombre de hasta 40 caracteres.';
  return null;
}

export function validateRoomCode(value: string): string | null {
  if (!/^\d{6}$/.test(value.trim())) return 'El código debe tener 6 números.';
  return null;
}
