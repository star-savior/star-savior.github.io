// An individual attribute's badge, not the archive's aggregate rank.
export function trainingGrade(data, points) {
  if (!Number.isInteger(points) || !data.difficulties.some(d => points >= 0 && points <= d.max)) {
    return null;
  }
  for (let i = data.bands.length - 1; i >= 0; i--) {
    if (points >= data.bands[i].min) return data.bands[i].name;
  }
  return null;
}

// Return the training factor only, before unit, equipment and passive modifiers.
// Input must contain all five final integer attributes. The form enforces the
// selected difficulty; no released normal Journey accepts more than the largest cap.
export function graduation(data, unitId, values) {
  const role = data.roles[data.unitRoles[unitId]];
  if (!role) throw new RangeError(`Unknown graduation unit: ${unitId}`);
  const max = data.difficulties.reduce((cap, row) => Math.max(cap, row.max), 0);
  return data.attributes.map(({key, stat, statName: name, unit, coefficient}, index) => {
    const points = values?.[key];
    if (!Number.isInteger(points) || points < 0 || points > max) {
      throw new RangeError(`${key} must be a final training value from 0 to ${max}`);
    }
    // NKM stores flat stats as whole points, but rate stats as hundredths of a
    // displayed percent. Truncate the native value, not the displayed percent.
    const multiplier = role.multipliers[index];
    const scaled = points * (coefficient * 0.0001);
    const native = Math.trunc(scaled * (unit === '%' ? multiplier : multiplier * 0.0001));
    return {stat, name, unit, value: unit === '%' ? native / 100 : native};
  });
}
