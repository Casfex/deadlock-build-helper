// Days with special rules. Those matches say little about normal ones, so they stay out of the item scores.
const EVENTS = [
  [Date.UTC(2026, 11, 22), Date.UTC(2026, 11, 28)], // Christmas Broker: free extra items and a fifth active item
];
/** seconds = start of the hour or day that was downloaded. */
export const special = (seconds) => EVENTS.some(([from, to]) => seconds * 1000 >= from && seconds * 1000 < to);
/** For the files of matches.mjs, called <kind>-<seconds>.json.gz. */
export const normalFile = (name) => !special(Number(name.match(/-(\d+)/)[1]));
