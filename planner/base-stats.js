// Only expose decisions that change a reported stat. The ordinary skill is
// innate at Lv.1; blossom requires the final limit break, not a fresh Lv.1.
export function passiveOptions(db, uid, blossom = false) {
  const row = db.passives[uid];
  if (!row) return null;
  const canBlossom = row.blossom !== undefined;
  const levels = blossom && canBlossom ? [row.levels.length] : row.levels.map((_, i) => i + 1);
  return {levels, defaultLevel: levels[0], canBlossom};
}

// Use the selected resonance as an *effective* grade (its level gate met).
// Damage is the stat-screen bonus: 50 means 150% of normal before other effects.
// These are inputs to the final sheet; apply caps only after adding Journey.
export function heroBase(db, uid, grade = 0, passiveLevel, blossom = false) {
  const base = db.units[uid];
  if (!base) throw new RangeError(`Unknown Savior edition: ${uid}`);
  if (!Number.isInteger(grade) || grade < 0 || grade > 10) throw new RangeError(`Invalid resonance: ${grade}`);
  const stats = {...base};
  for (const step of db.resonance[uid] ?? []) {
    if (step.grade > grade) break;
    stats[step.stat] += step.value;
  }
  const passive = db.passives[uid];
  if (passive) {
    if (blossom && passive.blossom !== undefined) {
      stats[passive.stat] += passive.blossom;
    } else {
      const level = passiveLevel ?? 1;
      if (!Number.isInteger(level) || level < 1 || level > passive.levels.length) {
        throw new RangeError(`Invalid unique passive level for ${uid}: ${level}`);
      }
      stats[passive.stat] += passive.levels[level - 1];
    }
  }
  return stats;
}
