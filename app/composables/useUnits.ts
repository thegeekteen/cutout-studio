// Inches or centimetres, as chosen by the user.

const unit = ref<'in' | 'cm'>(localStorage.getItem('unit') === 'cm' ? 'cm' : 'in')
watch(unit, (u) => localStorage.setItem('unit', u))
const length = (inches: number) => (unit.value === 'in' ? inches : inches * 2.54).toFixed(unit.value === 'in' ? 2 : 1)
const sizeText = (p: Picture) =>
  p.width_in === null ? 'Nothing left' : `${length(p.width_in)} × ${length(p.height_in!)} ${unit.value}`

const all = {
  unit, length, sizeText,
}
export const useUnits = () => all
