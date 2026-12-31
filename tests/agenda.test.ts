import { describe, expect, it } from 'vitest';
import { demoData } from '../src/data';
import { addDays, formatDuration, formatWeekRange, getCalendarBounds, getEventDurationMinutes, getWeekDays, getWeekLoad, layoutDayEvents, startOfWeek } from '../src/lib/agenda';
import type { CalendarEvent } from '../src/types';

const makeEvent = (id: string, start: string, end: string, date = '2026-12-30'): CalendarEvent => ({
  ...demoData.events[0],
  id,
  date,
  start,
  end,
});

describe('navigation de l’agenda', () => {
  it('calcule des semaines du lundi au dimanche, y compris au changement d’année', () => {
    expect(startOfWeek('2026-12-31')).toBe('2026-12-28');
    expect(startOfWeek('2027-01-01')).toBe('2026-12-28');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    const days = getWeekDays('2026-12-31', '2026-12-31');
    expect(days).toHaveLength(7);
    expect(days[0].date).toBe('2026-12-28');
    expect(days[6].date).toBe('2027-01-03');
    expect(days[3].isToday).toBe(true);
    expect(formatWeekRange(days)).toContain('2026');
    expect(formatWeekRange(days)).toContain('2027');
  });
});

describe('charge de la semaine', () => {
  it('additionne les durées par type et ignore les événements annulés', () => {
    const days = getWeekDays('2026-12-30', '2026-12-30');
    const cancelled = { ...makeEvent('cancelled', '10:00', '11:00'), status: 'Annulé' as const };
    const load = getWeekLoad([...demoData.events, cancelled], days, 600);
    expect(load.totalMinutes).toBe(270);
    expect(load.byType).toEqual({ 'Rendez-vous': 60, Intervention: 120, 'Réunion': 60, 'Échéance': 30 });
    expect(load.occupation).toBe(45);
    expect(load.availableMinutes).toBe(330);
    expect(load.overloadMinutes).toBe(0);
  });

  it('signale un dépassement sans faire déborder l’anneau', () => {
    const days = getWeekDays('2026-12-30', '2026-12-30');
    const load = getWeekLoad(demoData.events, days, 60);
    expect(load.occupation).toBe(450);
    expect(load.ringOccupation).toBe(100);
    expect(load.availableMinutes).toBe(0);
    expect(load.overloadMinutes).toBe(210);
  });

  it('formate les durées en heures et minutes', () => {
    expect(formatDuration(0)).toBe('0 h');
    expect(formatDuration(30)).toBe('30 min');
    expect(formatDuration(330)).toBe('5 h 30');
  });
});

describe('positionnement des événements', () => {
  it('étend les horaires pour rendre les événements visibles', () => {
    const bounds = getCalendarBounds([makeEvent('early', '07:15', '07:45'), makeEvent('late', '21:00', '22:00')]);
    expect(bounds.startMinutes).toBe(420);
    expect(bounds.endMinutes).toBe(1320);
    expect(bounds.hours[0]).toBe(420);
    expect(bounds.hours[bounds.hours.length - 1]).toBe(1320);
  });

  it('place les chevauchements côte à côte et ignore les horaires invalides', () => {
    const bounds = getCalendarBounds([]);
    const layout = layoutDayEvents([
      makeEvent('a', '09:00', '10:00'),
      makeEvent('b', '09:30', '10:30'),
      makeEvent('c', '10:30', '11:00'),
      makeEvent('invalid', '11:00', '10:00'),
    ], bounds);
    const a = layout.find((item) => item.event.id === 'a')!;
    const b = layout.find((item) => item.event.id === 'b')!;
    const c = layout.find((item) => item.event.id === 'c')!;
    expect(layout).toHaveLength(3);
    expect(a.columnCount).toBe(2);
    expect(b.columnCount).toBe(2);
    expect(a.column).not.toBe(b.column);
    expect(c.columnCount).toBe(1);
    expect(a.top).toBe(64);
    expect(a.height).toBe(64);
    expect(getEventDurationMinutes(makeEvent('invalid', '11:00', '10:00'))).toBe(0);
  });
});
