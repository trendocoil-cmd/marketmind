/** Arabic-Indic (٠-٩) and Persian (۰-۹) digits → Western digits: every number on screen is written 0-9. */
export function westernDigits(s: string): string {
  return s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/** True when a line has a number a voice could misread (digits of any script). */
export function hasDigits(s: string): boolean {
  return /[0-9٠-٩۰-۹]/.test(s);
}
