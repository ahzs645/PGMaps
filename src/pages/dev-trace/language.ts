import { createContext, useContext } from 'react'
import type { Material } from './model'

export type Language = 'en' | 'pt'
export const LanguageContext = createContext<Language>('en')
export function useLanguage() {
  return translations(useContext(LanguageContext))
}
export function translations(lang: Language) {
  const pt = lang === 'pt'
  const locale = pt ? 'pt-BR' : 'en-CA'
  const t = (en: string, br: string) => (pt ? br : en)
  const num = (n: number, digits = 3) => n.toLocaleString(locale, { maximumFractionDigits: digits })
  const price = (n: number) => 'R$ ' + n.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const weight = (n: number | null) => (n === null ? '—' : num(n) + ' kg')
  const date = (iso: string) =>
    new Date(iso + 'T12:00:00Z').toLocaleDateString(locale, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    })
  const material = (m: Material) =>
    ({
      paper: t('Paper & cardboard', 'Papel e papelão'),
      plastic: t('Plastic', 'Plástico'),
      glass: t('Glass', 'Vidro'),
      metal: t('Metal', 'Metal'),
    })[m]
  return { lang, t, num, price, weight, date, material }
}
