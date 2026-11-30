// The VAT rate comes as a decimal: 0.25 is shown as "25 %"
const vatFormat = new Intl.NumberFormat('sv-SE', {
  style: 'percent',
  maximumFractionDigits: 2,
})

export const formatVat = (rate: number) => vatFormat.format(rate)
