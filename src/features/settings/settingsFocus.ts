/**
 * Lets another screen open Settings at one field. The request is kept for the
 * next time Settings mounts and used once.
 */
export type SettingsFocusTarget = 'budget';

let pending: SettingsFocusTarget | null = null;

export function requestSettingsFocus(target: SettingsFocusTarget): void {
  pending = target;
}

export function takeSettingsFocus(): SettingsFocusTarget | null {
  const target = pending;
  pending = null;
  return target;
}
