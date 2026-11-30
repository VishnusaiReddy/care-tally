export const defaultCategory = 'hospital'

export const paymentCategories = {
  hospital: 'categoryHospital',
  pharmacy: 'categoryPharmacy',
  opd: 'categoryOpd',
  lab: 'categoryLab',
}

const categoryTerms = /(?<pharmacy>\b(?:pharmacy|medicines?|refills?)\b|दवा|फ़ार्मेसी|మందులు|ఫార్మసీ)|(?<lab>\b(?:lab(?:oratory)?|tests?)\b|लैब|जाँच|ల్యాబ్|పరీక్ష)|(?<opd>\b(?:doctors?|opd)\b|डॉक्टर|ओपीडी|డాక్టర్|ఓపీడీ)/iu

export function detectCategory(text) {
  const match = categoryTerms.exec(text)
  return match ? Object.keys(match.groups).find((key) => match.groups[key]) : undefined
}

export function stripCategoryTerms(text) {
  return text.replaceAll(new RegExp(categoryTerms, 'giu'), '').trim()
}

export function categoryLabel(category, t) {
  return t(paymentCategories[Object.hasOwn(paymentCategories, category) ? category : defaultCategory])
}
