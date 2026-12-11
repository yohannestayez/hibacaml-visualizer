export function shouldPickSlots(current: boolean, shorterDiameter: number) {
  return shorterDiameter >= (current ? 150 : 180)
}
