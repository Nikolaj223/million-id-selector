const formatter = new Intl.NumberFormat("ru-RU");

export function normalizeClientId(value) {
  return String(value ?? "").trim();
}

export function formatCount(value) {
  return formatter.format(value ?? 0);
}
