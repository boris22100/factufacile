import type { CalendarEvent, EventKind } from '../types';

export const AGENDA_CAPACITY_MINUTES = 35 * 60;
export const AGENDA_HOUR_HEIGHT = 64;

const DEFAULT_CALENDAR_START = 8 * 60;
const DEFAULT_CALENDAR_END = 20 * 60;

export interface AgendaDay {
  date: string;
  weekday: string;
  dayNumber: string;
  isToday: boolean;
}

export interface CalendarBounds {
  startMinutes: number;
  endMinutes: number;
  height: number;
  hours: number[];
}

export interface WeekLoad {
  byType: Record<EventKind, number>;
  totalMinutes: number;
  capacityMinutes: number;
  occupation: number;
  ringOccupation: number;
  availableMinutes: number;
  overloadMinutes: number;
}

export interface PositionedAgendaEvent {
  event: CalendarEvent;
  top: number;
  height: number;
  column: number;
  columnCount: number;
}

export const toDateInput = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const fromDateInput = (value: string) => {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day, 12);
};

export const addDays = (value: string, days: number) => {
  const date = fromDateInput(value);
  if (Number.isNaN(date.getTime())) return value;
  date.setDate(date.getDate() + days);
  return toDateInput(date);
};

export const startOfWeek = (value: string) => {
  const date = fromDateInput(value);
  if (Number.isNaN(date.getTime())) return value;
  const daysSinceMonday = (date.getDay() + 6) % 7;
  return addDays(value, -daysSinceMonday);
};

export const getWeekDays = (anchor: string, today = toDateInput(new Date())): AgendaDay[] => {
  const monday = startOfWeek(anchor);
  return Array.from({ length: 7 }, (_, index) => {
    const date = addDays(monday, index);
    const value = fromDateInput(date);
    const weekday = new Intl.DateTimeFormat('fr-FR', { weekday: 'short' }).format(value).replace('.', '');
    return {
      date,
      weekday: weekday.charAt(0).toUpperCase() + weekday.slice(1),
      dayNumber: String(value.getDate()).padStart(2, '0'),
      isToday: date === today,
    };
  });
};

export const formatWeekRange = (days: AgendaDay[]) => {
  if (days.length === 0) return '';
  const start = fromDateInput(days[0].date);
  const end = fromDateInput(days[days.length - 1].date);
  const startOptions: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' };
  if (start.getFullYear() !== end.getFullYear()) startOptions.year = 'numeric';
  const startLabel = new Intl.DateTimeFormat('fr-FR', startOptions).format(start);
  const endLabel = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }).format(end);
  return `${startLabel} – ${endLabel}`;
};

export const minutesFromTime = (value: string) => {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
};

export const formatMinutesTime = (value: number) => {
  const hours = Math.floor(value / 60);
  const minutes = value % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
};

export const getEventDurationMinutes = (event: Pick<CalendarEvent, 'start' | 'end'>) => {
  const start = minutesFromTime(event.start);
  const end = minutesFromTime(event.end);
  if (start === null || end === null || end <= start) return 0;
  return end - start;
};

export const getCalendarBounds = (events: CalendarEvent[]): CalendarBounds => {
  let startMinutes = DEFAULT_CALENDAR_START;
  let endMinutes = DEFAULT_CALENDAR_END;
  events.forEach((event) => {
    const start = minutesFromTime(event.start);
    const end = minutesFromTime(event.end);
    if (start === null || end === null || end <= start) return;
    startMinutes = Math.min(startMinutes, Math.floor(start / 60) * 60);
    endMinutes = Math.max(endMinutes, Math.ceil(end / 60) * 60);
  });
  startMinutes = Math.max(0, startMinutes);
  endMinutes = Math.min(24 * 60, endMinutes);
  const hours: number[] = [];
  for (let minute = startMinutes; minute < endMinutes; minute += 120) hours.push(minute);
  if (hours[hours.length - 1] !== endMinutes) hours.push(endMinutes);
  return {
    startMinutes,
    endMinutes,
    height: (endMinutes - startMinutes) / 60 * AGENDA_HOUR_HEIGHT,
    hours,
  };
};

export const formatDuration = (value: number) => {
  const minutes = Math.max(0, Math.round(value));
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (hours === 0) return remainder === 0 ? '0 h' : `${remainder} min`;
  return remainder === 0 ? `${hours} h` : `${hours} h ${String(remainder).padStart(2, '0')}`;
};

export const getWeekLoad = (events: CalendarEvent[], days: AgendaDay[], capacityMinutes = AGENDA_CAPACITY_MINUTES): WeekLoad => {
  const dates = new Set(days.map((day) => day.date));
  const byType: Record<EventKind, number> = { 'Rendez-vous': 0, Intervention: 0, 'Réunion': 0, 'Échéance': 0 };
  events.filter((event) => dates.has(event.date) && event.status !== 'Annulé').forEach((event) => {
    byType[event.type] += getEventDurationMinutes(event);
  });
  const totalMinutes = Object.values(byType).reduce((sum, value) => sum + value, 0);
  const occupation = capacityMinutes > 0 ? Math.round(totalMinutes / capacityMinutes * 100) : 0;
  return {
    byType,
    totalMinutes,
    capacityMinutes,
    occupation,
    ringOccupation: Math.min(100, Math.max(0, occupation)),
    availableMinutes: Math.max(0, capacityMinutes - totalMinutes),
    overloadMinutes: Math.max(0, totalMinutes - capacityMinutes),
  };
};

export const layoutDayEvents = (events: CalendarEvent[], bounds: CalendarBounds): PositionedAgendaEvent[] => {
  const items = events.map((event) => {
    const start = minutesFromTime(event.start);
    const end = minutesFromTime(event.end);
    if (start === null || end === null || end <= start || end <= bounds.startMinutes || start >= bounds.endMinutes) return null;
    const visibleStart = Math.max(start, bounds.startMinutes);
    const visibleEnd = Math.min(end, bounds.endMinutes);
    return {
      event,
      start,
      end,
      top: (visibleStart - bounds.startMinutes) / 60 * AGENDA_HOUR_HEIGHT,
      height: Math.max(28, (visibleEnd - visibleStart) / 60 * AGENDA_HOUR_HEIGHT),
      column: 0,
      columnCount: 1,
    };
  }).filter((item): item is NonNullable<typeof item> => item !== null).sort((a, b) => a.start - b.start || a.end - b.end);

  const result: typeof items = [];
  let cluster: typeof items = [];
  let clusterEnd = -1;
  const flush = () => {
    const columnEnds: number[] = [];
    cluster.forEach((item) => {
      let column = columnEnds.findIndex((end) => end <= item.start);
      if (column === -1) {
        column = columnEnds.length;
        columnEnds.push(item.end);
      } else {
        columnEnds[column] = item.end;
      }
      item.column = column;
    });
    cluster.forEach((item) => { item.columnCount = columnEnds.length; });
    result.push(...cluster);
    cluster = [];
  };

  items.forEach((item) => {
    if (cluster.length > 0 && item.start >= clusterEnd) {
      flush();
      clusterEnd = -1;
    }
    cluster.push(item);
    clusterEnd = Math.max(clusterEnd, item.end);
  });
  flush();

  return result.map((item) => ({
    event: item.event,
    top: item.top,
    height: item.height,
    column: item.column,
    columnCount: item.columnCount,
  }));
};
