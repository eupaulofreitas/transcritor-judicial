export function formatTimeDisplay(sec: number): string {
  if (isNaN(sec) || sec < 0) return '00:00';
  const totalSecs = Math.floor(sec);
  const hours = Math.floor(totalSecs / 3600);
  const minutes = Math.floor((totalSecs % 3600) / 60);
  const seconds = totalSecs % 60;
  if (hours > 0) {
    return `${hours.toString().padStart(2, '0')}:${minutes
      .toString()
      .padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
  }
  return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
}

export function formatTimestampFull(sec: number): string {
  if (isNaN(sec) || sec < 0) return '00:00:00';
  const totalSecs = Math.floor(sec);
  const hours = Math.floor(totalSecs / 3600);
  const minutes = Math.floor((totalSecs % 3600) / 60);
  const seconds = totalSecs % 60;
  return `${hours.toString().padStart(2, '0')}:${minutes
    .toString()
    .padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
}

/**
 * Checks whether a speaker name is purely technical or generic (e.g. spk:0, speaker_0, Falante 1)
 * rather than a genuine civil identity confirmed by the user.
 */
export function isGenericSpeakerName(
  name?: string | null,
  label?: string | null,
  id?: string | null
): boolean {
  if (!name) return true;
  const lower = name.toLowerCase().trim();
  if (!lower) return true;
  if (label && lower === label.toLowerCase().trim()) return true;
  if (id && lower === id.toLowerCase().trim()) return true;
  if (/^spk:\d+$/i.test(lower)) return true;
  if (/^speaker_\d+$/i.test(lower)) return true;
  if (/^falante\s*\d+$/i.test(lower)) return true;
  return false;
}

/**
 * Formats a Date or timestamp string consistently into America/Cuiaba timezone (UTC-4)
 * ensuring exact alignment between UI and server-side reports.
 */
export function formatDateTimeCuiaba(date: Date | string | number | null | undefined): string {
  if (!date) return '—';
  try {
    const d = typeof date === 'object' && date instanceof Date ? date : new Date(date);
    if (isNaN(d.getTime())) return '—';
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Cuiaba',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(d);
  } catch {
    return new Date(date).toLocaleString('pt-BR');
  }
}
