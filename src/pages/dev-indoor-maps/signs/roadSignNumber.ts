/** SignForge's own page of a sign, with its history and where it comes from. */
export const signForgePage = (number: string) =>
  'https://projects.ahmadjalil.com/signforge/#/ca-bc/' + encodeURIComponent(number)
/** An id for the sign of a number, such as `r-001-u`. */
export const roadSignId = (number: string) =>
  number
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
