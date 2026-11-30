export const careVoiceActions = [
  'careProfile', 'saveCareProfile', 'addMedicine', 'renameMedicine', 'editMedicine', 'deleteMedicine',
  'addCareDocument', 'labelCareDocument', 'renameCareDocument', 'deleteCareDocument',
]

const documentTypes = ['prescription', 'labReport']
const isText = (value) => typeof value === 'string' && Boolean(value.trim())

export function isCareVoiceIntent(intent) {
  if (!careVoiceActions.includes(intent?.action)) return false
  switch (intent.action) {
    case 'careProfile': return ['hospitalName', 'doctorName', 'specialist', 'lastCheckup'].includes(intent.field) && isText(intent.value)
    case 'saveCareProfile': return true
    case 'addMedicine': return isText(intent.medicine?.name)
      && Number.isFinite(intent.medicine.tabletsTotal) && Number.isFinite(intent.medicine.perDay)
    case 'renameMedicine': return isText(intent.target) && isText(intent.name)
    case 'editMedicine': return isText(intent.target)
    case 'deleteMedicine': return intent.target === undefined || isText(intent.target)
    case 'addCareDocument': return documentTypes.includes(intent.type) && (intent.title === undefined || isText(intent.title))
    case 'deleteCareDocument': return documentTypes.includes(intent.type)
    default: return documentTypes.includes(intent.type) && isText(intent.title)
  }
}
