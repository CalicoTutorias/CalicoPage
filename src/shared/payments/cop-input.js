/** "40.000", "40,000" o "40000" → 40000; cualquier otra cosa → NaN. */
export function parseCopPrice(value) {
  const normalized = String(value ?? '').trim().replace(/[.,\s]/g, '');
  return /^\d+$/.test(normalized) ? Number(normalized) : Number.NaN;
}
