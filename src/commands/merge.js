/**
 * Merge guild slash-command manifests without letting the two VEXORA
 * registrars delete commands owned by the other runtime.
 */
export function mergeCommandDefinitions(existing = [], additions = [], options = {}) {
  const { preferAdditions = false, removeNames = [] } = options;
  const merged = new Map();
  const clean = command => {
    const value = { ...command };
    delete value.id;
    delete value.application_id;
    delete value.guild_id;
    delete value.version;
    return value;
  };
  for (const command of existing) {
    if (command && typeof command.name === "string") merged.set(command.name, clean(command));
  }
  for (const command of additions) {
    if (!command || typeof command.name !== "string") continue;
    if (preferAdditions || !merged.has(command.name)) merged.set(command.name, clean(command));
  }
  for (const name of removeNames) merged.delete(name);
  return [...merged.values()];
}
