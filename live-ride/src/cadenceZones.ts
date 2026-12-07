export const cadenceZones = [
  { id: 'very-slow', label: 'Very slow', range: '<50 RPM', max: 49 },
  { id: 'slow', label: 'Slow', range: '50–69 RPM', max: 69 },
  { id: 'moderate', label: 'Moderate', range: '70–89 RPM', max: 89 },
  { id: 'fast', label: 'Fast', range: '90–110 RPM', max: 110 },
  { id: 'very-fast', label: 'Very fast', range: '>110 RPM', max: Infinity },
] as const

export function cadenceZone(rpm: number | null | undefined) {
  if (rpm == null || !Number.isFinite(rpm) || rpm <= 0) return undefined
  return cadenceZones.find(zone => Math.round(rpm) <= zone.max)
}
