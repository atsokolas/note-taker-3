import { roomHours } from './roomHours';

test('lamplight from midnight to five, a broadsheet on Sunday mornings, and nothing otherwise', () => {
  expect(roomHours(new Date(2026, 10, 18, 1, 30))).toEqual({ hour: 'lamplight', light: 'night', day: '' });
  expect(roomHours(new Date(2026, 10, 22, 9, 0))).toEqual({ hour: '', light: 'day', day: 'sunday-morning' });
  expect(roomHours(new Date(2026, 10, 22, 2, 0))).toEqual({ hour: 'lamplight', light: 'night', day: '' });
  expect(roomHours(new Date(2026, 10, 22, 13, 0))).toEqual({ hour: '', light: 'day', day: '' });
});

test('the wall’s skies turn golden at either end of the day and dark at night', () => {
  const light = (hour) => roomHours(new Date(2026, 10, 18, hour, 0)).light;
  expect([4, 5, 7, 8, 16, 17, 20, 21].map(light))
    .toEqual(['night', 'golden', 'golden', 'day', 'day', 'golden', 'golden', 'night']);
});
