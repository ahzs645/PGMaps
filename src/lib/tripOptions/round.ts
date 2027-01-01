const digits = new Map<string, number>()
/** To the smallest coin of the currency: whole yen, whole cents. */
export function roundMoney(amount: number, currency: string): number {
  let places = digits.get(currency)
  if (places === undefined) {
    places = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2
    digits.set(currency, places)
  }
  const scale = 10 ** places
  return Math.round(amount * scale) / scale
}
